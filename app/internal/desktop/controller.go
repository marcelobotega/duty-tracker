package desktop

import (
	"sync"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
)

// RuntimeWindow is the subset of a Wails window the controller drives. It keeps the controller
// testable without starting an AppKit/Wails runtime; *application.WebviewWindow satisfies it.
type RuntimeWindow interface {
	ID() uint
	Name() string
	Show() application.Window
	Hide() application.Window
	Focus()
	Restore()
	IsVisible() bool
	IsMinimised() bool
	IsFullscreen() bool
	SetBackgroundColour(colour application.RGBA) application.Window
	EmitEvent(name string, data ...any) bool
	OnWindowEvent(eventType events.WindowEventType, callback func(event *application.WindowEvent)) func()
}

// EventSource is the application event surface the shell subscribes to; *application.EventManager
// satisfies it.
type EventSource interface {
	OnApplicationEvent(
		eventType events.ApplicationEventType,
		callback func(event *application.ApplicationEvent),
	) func()
}

// DarkModeReader reports whether macOS is currently in dark mode; *application.EnvironmentManager
// satisfies it.
type DarkModeReader interface {
	IsDarkMode() bool
}

// ControllerOptions wires the main-window controller to its runtime seams.
type ControllerOptions struct {
	NewWindow       func(options application.WebviewWindowOptions) RuntimeWindow
	Events          EventSource
	DarkMode        DarkModeReader
	ApplyAppearance func(preference ThemePreference)
	InitialTheme    ThemePreference
}

// MainWindowController owns the single main window (#506, #608): it creates the hidden window,
// shows it once the page finishes loading, brings it back after close, and keeps its canvas in
// step with the theme. A closed window is destroyed by Wails, so the next Show recreates it.
type MainWindowController struct {
	mu               sync.Mutex
	newWindow        func(options application.WebviewWindowOptions) RuntimeWindow
	darkMode         DarkModeReader
	applyAppearance  func(preference ThemePreference)
	preference       ThemePreference
	window           RuntimeWindow
	windowStops      []func()
	eventStops       []func()
	visibleRequested bool
	loaded           bool
}

// NewMainWindowController registers the OS theme listener and prepares the controller. It does
// not create the window until Show is called.
func NewMainWindowController(options ControllerOptions) *MainWindowController {
	controller := &MainWindowController{
		newWindow:       options.NewWindow,
		darkMode:        options.DarkMode,
		applyAppearance: options.ApplyAppearance,
		preference:      NormalizeThemePreference(options.InitialTheme),
	}
	if controller.applyAppearance == nil {
		controller.applyAppearance = func(preference ThemePreference) {
			applyAppAppearance(NormalizeThemePreference(preference))
		}
	}

	if options.Events != nil {
		stop := options.Events.OnApplicationEvent(events.Common.ThemeChanged, func(*application.ApplicationEvent) {
			controller.onSystemThemeChanged()
		})
		controller.eventStops = append(controller.eventStops, stop)
	}

	return controller
}

// Show brings the window forward, creating it if it was closed. A new window stays hidden until
// its page finishes loading. A command requested before the window exists is delivered through
// the Wails event runtime rather than replayed by the shell (#737).
func (c *MainWindowController) Show() {
	c.mu.Lock()
	c.visibleRequested = true

	if c.window == nil {
		window := c.newWindow(WindowOptions(c.preference, c.systemDark()))
		c.window = window
		c.loaded = false
		c.attachWindowLocked(window)
		c.mu.Unlock()

		return
	}

	window := c.window
	loaded := c.loaded
	c.mu.Unlock()

	if window.IsMinimised() {
		window.Restore()
	}

	if loaded {
		window.Show()
		window.Focus()
	}
}

// Toggle hides a visible window and brings a hidden one forward, matching the tray's left click.
func (c *MainWindowController) Toggle() {
	c.mu.Lock()
	window := c.window
	windowVisible := window != nil && window.IsVisible()
	if windowVisible {
		c.visibleRequested = false
	}
	c.mu.Unlock()

	if windowVisible {
		window.Hide()

		return
	}

	c.Show()
}

// Send emits a command to the existing window without creating one. A command that arrives
// while the window is creating waits for the Wails runtime rather than opening a window.
func (c *MainWindowController) Send(command any) {
	c.mu.Lock()
	window := c.window
	c.mu.Unlock()

	if window != nil {
		window.EmitEvent(contract.AppCommandChannel, command)
	}
}

// ApplyThemePreference sets the stored preference, applies it to NSApp and repaints the window
// canvas. It is called on startup and on every theme write.
func (c *MainWindowController) ApplyThemePreference(preference ThemePreference) {
	preference = NormalizeThemePreference(preference)

	c.mu.Lock()
	c.preference = preference
	window := c.window
	systemDark := c.systemDark()
	applyAppearance := c.applyAppearance
	c.mu.Unlock()

	if applyAppearance != nil {
		applyAppearance(preference)
	}

	if window != nil {
		window.SetBackgroundColour(ResolveWindowCanvasColour(preference, systemDark))
	}
}

// ThemePreference returns the current stored preference.
func (c *MainWindowController) ThemePreference() ThemePreference {
	c.mu.Lock()
	defer c.mu.Unlock()

	return c.preference
}

// OwnsWindow reports whether the id belongs to the current main window, for the IPC sender check.
func (c *MainWindowController) OwnsWindow(id uint) bool {
	c.mu.Lock()
	defer c.mu.Unlock()

	return c.window != nil && c.window.ID() == id
}

// Close releases the event subscriptions on quit. Wails destroys the native windows itself.
func (c *MainWindowController) Close() {
	c.mu.Lock()
	stops := append([]func(){}, c.windowStops...)
	stops = append(stops, c.eventStops...)
	c.windowStops = nil
	c.eventStops = nil
	c.window = nil
	c.loaded = false
	c.visibleRequested = false
	c.mu.Unlock()

	for _, stop := range stops {
		if stop != nil {
			stop()
		}
	}
}

func (c *MainWindowController) attachWindowLocked(window RuntimeWindow) {
	stops := []func(){
		window.OnWindowEvent(events.Common.WindowClosing, func(*application.WindowEvent) {
			c.forgetWindow(window)
		}),
		window.OnWindowEvent(events.Mac.WebViewDidFinishNavigation, func(*application.WindowEvent) {
			c.onPageLoaded(window)
		}),
		window.OnWindowEvent(events.Common.WindowFullscreen, func(*application.WindowEvent) {
			c.sendWindowState(window, true)
		}),
		window.OnWindowEvent(events.Common.WindowUnFullscreen, func(*application.WindowEvent) {
			c.sendWindowState(window, false)
		}),
	}
	c.windowStops = stops
}

func (c *MainWindowController) forgetWindow(window RuntimeWindow) {
	c.mu.Lock()
	if c.window != window {
		c.mu.Unlock()

		return
	}

	stops := c.windowStops
	c.window = nil
	c.windowStops = nil
	c.loaded = false
	c.mu.Unlock()

	for _, stop := range stops {
		if stop != nil {
			stop()
		}
	}
}

func (c *MainWindowController) onPageLoaded(window RuntimeWindow) {
	c.mu.Lock()
	if c.window != window {
		c.mu.Unlock()

		return
	}

	firstLoad := !c.loaded
	c.loaded = true
	show := firstLoad && c.visibleRequested
	c.mu.Unlock()

	if show {
		window.Show()
		window.Focus()
	}

	// Every load gets the native state, including a reload while the window is full screen.
	c.sendWindowState(window, window.IsFullscreen())
}

func (c *MainWindowController) sendWindowState(window RuntimeWindow, fullscreen bool) {
	if window == nil {
		return
	}

	window.EmitEvent(contract.AppCommandChannel, contract.AppCommandPayload{
		Type:       contract.AppCommandWindowState,
		Fullscreen: &fullscreen,
	})
}

func (c *MainWindowController) onSystemThemeChanged() {
	c.mu.Lock()
	preference := c.preference
	window := c.window
	systemDark := c.systemDark()
	c.mu.Unlock()

	if window != nil {
		window.SetBackgroundColour(ResolveWindowCanvasColour(preference, systemDark))
	}
}

func (c *MainWindowController) systemDark() bool {
	if c.darkMode == nil {
		return false
	}

	return c.darkMode.IsDarkMode()
}

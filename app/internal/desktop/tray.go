package desktop

import (
	"errors"
	"fmt"
	"sync"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// TrayRefreshInterval is how often the status line is recomputed; a handover is a minute boundary,
// not an event.
const TrayRefreshInterval = 60 * time.Second

// TrayRuntime is the subset of Wails' SystemTray the tray controller drives. The accepted
// deviations (#742) mean there is no tooltip, identifier or position call here.
type TrayRuntime interface {
	SetTemplateIcon(icon []byte)
	SetMenu(menu *application.Menu)
	OnClick(handler func())
	OnRightClick(handler func())
	OpenMenu()
	Destroy()
}

// TrayTicker is the timer seam so tests can drive refreshes without waiting a minute.
type TrayTicker interface {
	Chan() <-chan time.Time
	Stop()
}

type timeTicker struct {
	ticker *time.Ticker
}

func (t *timeTicker) Chan() <-chan time.Time { return t.ticker.C }
func (t *timeTicker) Stop()                  { t.ticker.Stop() }

// TrayOptions wires the tray to its store read, window actions and platform factory.
type TrayOptions struct {
	ReadCurrent     func() CurrentOnCall
	ReadUpdateReady func() bool
	Actions         TrayMenuActions
	ToggleWindow    func()
	NewTray         func() (TrayRuntime, error)
	NewTicker       func(time.Duration) TrayTicker
	BuildMenu       func(rows []TrayMenuRow, ready bool) *application.Menu
	Icon            []byte
	UpdateIcon      []byte
}

// AppTray is the menu-bar extra (#506): left click toggles the window, right click opens its
// status menu, and a ticker plus window-focus events refresh the status.
type AppTray struct {
	mu          sync.Mutex
	runtime     TrayRuntime
	options     TrayOptions
	icon        []byte
	updateIcon  []byte
	iconApplied bool
	lastReady   bool
	buildMenu   func(rows []TrayMenuRow, ready bool) *application.Menu
	ticker      TrayTicker
	done        chan struct{}
	destroyed   bool
}

// CreateAppTray builds the status item. A setup failure destroys the half-built runtime so no
// stray status item outlives the error.
func CreateAppTray(options TrayOptions) (tray *AppTray, err error) {
	if options.NewTray == nil {
		return nil, errors.New("desktop: tray runtime factory is required")
	}
	if options.ReadCurrent == nil {
		return nil, errors.New("desktop: tray status reader is required")
	}
	runtime, err := options.NewTray()
	if err != nil {
		return nil, err
	}
	if runtime == nil {
		return nil, errors.New("desktop: tray runtime factory returned nil")
	}

	icon := options.Icon
	if len(icon) == 0 {
		icon = TrayIconPNG()
	}
	updateIcon := options.UpdateIcon
	if len(updateIcon) == 0 {
		updateIcon = TrayUpdateIconPNG()
	}
	buildMenu := options.BuildMenu
	if buildMenu == nil {
		buildMenu = func(rows []TrayMenuRow, _ bool) *application.Menu {
			return BuildWailsTrayMenu(rows)
		}
	}
	newTicker := options.NewTicker
	if newTicker == nil {
		newTicker = func(interval time.Duration) TrayTicker {
			return &timeTicker{ticker: time.NewTicker(interval)}
		}
	}

	result := &AppTray{
		runtime:    runtime,
		options:    options,
		icon:       append([]byte(nil), icon...),
		updateIcon: append([]byte(nil), updateIcon...),
		buildMenu:  buildMenu,
		done:       make(chan struct{}),
	}

	defer func() {
		if recovered := recover(); recovered != nil {
			runtime.Destroy()
			tray = nil
			err = fmt.Errorf("desktop: tray setup failed: %v", recovered)
		}
	}()

	runtime.OnClick(func() {
		if options.ToggleWindow != nil {
			options.ToggleWindow()
		}
	})
	runtime.OnRightClick(func() {
		result.Refresh()
		runtime.OpenMenu()
	})
	result.Refresh()

	result.ticker = newTicker(TrayRefreshInterval)
	go result.loop()

	return result, nil
}

func (t *AppTray) loop() {
	if t.ticker == nil {
		return
	}
	for {
		select {
		case <-t.done:
			return
		case _, ok := <-t.ticker.Chan():
			if !ok {
				return
			}
			t.Refresh()
		}
	}
}

// Refresh rereads the current period and update-ready state and installs a fresh menu and icon,
// so the next open cannot be stale.
func (t *AppTray) Refresh() {
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.destroyed {
		return
	}

	ready := t.options.ReadUpdateReady != nil && t.options.ReadUpdateReady()
	if !t.iconApplied || ready != t.lastReady {
		icon := t.icon
		if ready {
			icon = t.updateIcon
		}
		t.runtime.SetTemplateIcon(icon)
		t.iconApplied = true
		t.lastReady = ready
	}

	rows := TrayMenuTemplate(t.options.ReadCurrent(), t.options.Actions, ready)
	menu := t.buildMenu(rows, ready)
	t.runtime.SetMenu(menu)
}

// Destroy stops the refresh timer and removes the status item. It is safe to call more than once.
func (t *AppTray) Destroy() {
	t.mu.Lock()
	if t.destroyed {
		t.mu.Unlock()
		return
	}
	t.destroyed = true
	close(t.done)
	ticker := t.ticker
	runtime := t.runtime
	t.mu.Unlock()

	if ticker != nil {
		ticker.Stop()
	}
	if runtime != nil {
		runtime.Destroy()
	}
}

// CreateTrayOrReport turns a tray failure into a missing tray with a log line: a status bar that
// refuses the icon is not worth refusing to start over, and the window close fallback quits when
// there is no tray.
func CreateTrayOrReport(options TrayOptions, logf func(string, ...any)) *AppTray {
	tray, err := CreateAppTray(options)
	if err != nil {
		if logf != nil {
			logf("[tray] the menu-bar icon could not be created: %v", err)
		}

		return nil
	}

	return tray
}

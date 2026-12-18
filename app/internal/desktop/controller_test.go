package desktop

import (
	"encoding/json"
	"testing"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
)

type fakeWindow struct {
	id         uint
	visible    bool
	minimised  bool
	fullscreen bool
	focused    int
	shown      int
	hidden     int
	restored   int
	background application.RGBA
	events     map[events.WindowEventType][]func(*application.WindowEvent)
	stops      []func()
	emitted    []emittedEvent
}

type emittedEvent struct {
	name string
	data any
}

func newFakeWindow(options application.WebviewWindowOptions) *fakeWindow {
	return &fakeWindow{
		id:         nextFakeWindowID(),
		visible:    !options.Hidden,
		background: options.BackgroundColour,
		events:     make(map[events.WindowEventType][]func(*application.WindowEvent)),
	}
}

var fakeWindowID uint

func nextFakeWindowID() uint {
	fakeWindowID++

	return fakeWindowID
}

func (w *fakeWindow) ID() uint     { return w.id }
func (w *fakeWindow) Name() string { return MainWindowName }

func (w *fakeWindow) Show() application.Window {
	w.visible = true
	w.shown++

	return nil
}

func (w *fakeWindow) Hide() application.Window {
	w.visible = false
	w.hidden++

	return nil
}

func (w *fakeWindow) Focus()             { w.focused++ }
func (w *fakeWindow) Restore()           { w.restored++; w.minimised = false }
func (w *fakeWindow) IsVisible() bool    { return w.visible }
func (w *fakeWindow) IsMinimised() bool  { return w.minimised }
func (w *fakeWindow) IsFullscreen() bool { return w.fullscreen }

func (w *fakeWindow) SetBackgroundColour(colour application.RGBA) application.Window {
	w.background = colour

	return nil
}

func (w *fakeWindow) EmitEvent(name string, data ...any) bool {
	var payload any
	if len(data) == 1 {
		payload = data[0]
	} else if len(data) > 0 {
		payload = data
	}
	w.emitted = append(w.emitted, emittedEvent{name: name, data: payload})

	return true
}

func (w *fakeWindow) OnWindowEvent(eventType events.WindowEventType, callback func(*application.WindowEvent)) func() {
	w.events[eventType] = append(w.events[eventType], callback)
	removed := false

	return func() {
		if removed {
			return
		}
		removed = true
		w.stops = append(w.stops, func() {})
	}
}

func (w *fakeWindow) fire(eventType events.WindowEventType) {
	for _, callback := range append([]func(*application.WindowEvent){}, w.events[eventType]...) {
		callback(application.NewWindowEvent())
	}
}

type windowState struct {
	Type       string `json:"type"`
	Fullscreen bool   `json:"fullscreen"`
}

func (w *fakeWindow) windowStates(t *testing.T) []windowState {
	t.Helper()

	var states []windowState
	for _, emitted := range w.emitted {
		if emitted.name != contract.AppCommandChannel {
			continue
		}

		encoded, err := json.Marshal(emitted.data)
		if err != nil {
			t.Fatalf("marshal command: %v", err)
		}

		var state windowState
		if err := json.Unmarshal(encoded, &state); err != nil {
			t.Fatalf("unmarshal window state: %v", err)
		}

		states = append(states, state)
	}

	return states
}

type fakeEvents struct {
	listeners map[events.ApplicationEventType]map[int]func(*application.ApplicationEvent)
	stopped   map[events.ApplicationEventType]int
	nextID    int
}

func newFakeEvents() *fakeEvents {
	return &fakeEvents{
		listeners: make(map[events.ApplicationEventType]map[int]func(*application.ApplicationEvent)),
		stopped:   make(map[events.ApplicationEventType]int),
	}
}

func (f *fakeEvents) OnApplicationEvent(eventType events.ApplicationEventType, callback func(*application.ApplicationEvent)) func() {
	if f.listeners[eventType] == nil {
		f.listeners[eventType] = make(map[int]func(*application.ApplicationEvent))
	}
	f.nextID++
	id := f.nextID
	f.listeners[eventType][id] = callback

	return func() {
		if _, ok := f.listeners[eventType][id]; !ok {
			return
		}
		delete(f.listeners[eventType], id)
		f.stopped[eventType]++
	}
}

func (f *fakeEvents) fire(eventType events.ApplicationEventType) {
	callbacks := make([]func(*application.ApplicationEvent), 0, len(f.listeners[eventType]))
	for _, callback := range f.listeners[eventType] {
		callbacks = append(callbacks, callback)
	}
	for _, callback := range callbacks {
		callback(&application.ApplicationEvent{})
	}
}

type fakeEnvironment struct {
	dark bool
}

func (f *fakeEnvironment) IsDarkMode() bool { return f.dark }

type controllerFixture struct {
	events      *fakeEvents
	environment *fakeEnvironment
	applied     []ThemePreference
	created     []*fakeWindow
	options     []application.WebviewWindowOptions
	controller  *MainWindowController
}

func newControllerFixture(initial ThemePreference) *controllerFixture {
	fixture := &controllerFixture{
		events:      newFakeEvents(),
		environment: &fakeEnvironment{},
	}

	fixture.controller = NewMainWindowController(ControllerOptions{
		NewWindow: func(options application.WebviewWindowOptions) RuntimeWindow {
			window := newFakeWindow(options)
			fixture.created = append(fixture.created, window)
			fixture.options = append(fixture.options, options)

			return window
		},
		Events:   fixture.events,
		DarkMode: fixture.environment,
		ApplyAppearance: func(preference ThemePreference) {
			fixture.applied = append(fixture.applied, preference)
		},
		InitialTheme: initial,
	})

	return fixture
}

func TestControllerShowsWindowOnlyWhenThePageFinishesLoading(t *testing.T) {
	fixture := newControllerFixture(ThemeSystem)

	fixture.controller.Show()

	if len(fixture.created) != 1 {
		t.Fatalf("created %d windows, want 1", len(fixture.created))
	}

	window := fixture.created[0]
	if window.shown != 0 || window.visible {
		t.Fatalf("new window shown before the page loaded: shown=%d visible=%v", window.shown, window.visible)
	}

	window.fire(events.Mac.WebViewDidFinishNavigation)

	if window.shown != 1 || !window.visible || window.focused != 1 {
		t.Fatalf("after load: shown=%d visible=%v focused=%d, want shown, visible and focused", window.shown, window.visible, window.focused)
	}
}

func TestControllerReusesTheWindow(t *testing.T) {
	fixture := newControllerFixture(ThemeSystem)

	fixture.controller.Show()
	fixture.controller.Show()

	if len(fixture.created) != 1 {
		t.Fatalf("created %d windows, want 1", len(fixture.created))
	}
}

func TestControllerToggleHidesAVisibleWindow(t *testing.T) {
	fixture := newControllerFixture(ThemeSystem)

	fixture.controller.Show()
	window := fixture.created[0]
	window.fire(events.Mac.WebViewDidFinishNavigation)

	fixture.controller.Toggle()

	if window.visible || window.hidden != 1 {
		t.Fatalf("after toggle: visible=%v hidden=%d, want hidden", window.visible, window.hidden)
	}
}

func TestControllerToggleShowsAHiddenWindow(t *testing.T) {
	fixture := newControllerFixture(ThemeSystem)

	fixture.controller.Show()
	window := fixture.created[0]
	window.fire(events.Mac.WebViewDidFinishNavigation)
	fixture.controller.Toggle()

	fixture.controller.Toggle()

	if !window.visible || window.shown != 2 || window.focused != 2 {
		t.Fatalf("after second toggle: visible=%v shown=%d focused=%d, want shown and focused", window.visible, window.shown, window.focused)
	}
}

func TestControllerRestoresAMinimisedWindow(t *testing.T) {
	fixture := newControllerFixture(ThemeSystem)

	fixture.controller.Show()
	window := fixture.created[0]
	window.fire(events.Mac.WebViewDidFinishNavigation)
	window.minimised = true
	window.visible = false

	fixture.controller.Show()

	if window.minimised || window.restored != 1 || !window.visible {
		t.Fatalf("minimised=%v restored=%d visible=%v, want restored and visible", window.minimised, window.restored, window.visible)
	}
}

func TestControllerCreatesAFreshWindowAfterTheLastOneClosed(t *testing.T) {
	fixture := newControllerFixture(ThemeSystem)

	fixture.controller.Show()
	first := fixture.created[0]
	first.fire(events.Mac.WebViewDidFinishNavigation)
	first.fire(events.Common.WindowClosing)

	fixture.controller.Show()

	if len(fixture.created) != 2 {
		t.Fatalf("created %d windows after close, want 2", len(fixture.created))
	}

	second := fixture.created[1]
	second.fire(events.Mac.WebViewDidFinishNavigation)

	if second.shown != 1 || !second.visible {
		t.Fatalf("recreated window shown=%d visible=%v, want shown", second.shown, second.visible)
	}
}

func TestControllerDoesNotShowAWindowHiddenBeforeItWasReady(t *testing.T) {
	fixture := newControllerFixture(ThemeSystem)

	fixture.controller.Show()
	window := fixture.created[0]
	window.fire(events.Mac.WebViewDidFinishNavigation)
	fixture.controller.Toggle()
	window.fire(events.Mac.WebViewDidFinishNavigation)

	if window.visible {
		t.Fatal("a later load event showed a window the user hid")
	}
}

func TestControllerSendsFullScreenStateChanges(t *testing.T) {
	fixture := newControllerFixture(ThemeSystem)

	fixture.controller.Show()
	window := fixture.created[0]
	window.fire(events.Mac.WebViewDidFinishNavigation)
	window.emitted = nil

	window.fire(events.Common.WindowFullscreen)
	window.fire(events.Common.WindowUnFullscreen)

	states := window.windowStates(t)
	want := []windowState{
		{Type: contract.AppCommandWindowState, Fullscreen: true},
		{Type: contract.AppCommandWindowState, Fullscreen: false},
	}

	if len(states) != len(want) || states[0] != want[0] || states[1] != want[1] {
		t.Fatalf("window states = %+v, want %+v", states, want)
	}
}

func TestControllerResendsWindowStateAfterEveryLoad(t *testing.T) {
	fixture := newControllerFixture(ThemeSystem)

	fixture.controller.Show()
	window := fixture.created[0]
	window.fullscreen = true
	window.fire(events.Mac.WebViewDidFinishNavigation)
	window.fire(events.Mac.WebViewDidFinishNavigation)

	states := window.windowStates(t)
	if len(states) != 2 {
		t.Fatalf("sent %d window states, want 2 after reload", len(states))
	}

	for i, state := range states {
		if state != (windowState{Type: contract.AppCommandWindowState, Fullscreen: true}) {
			t.Errorf("state[%d] = %+v, want fullscreen true", i, state)
		}
	}
}

func TestControllerAppliesThemePreferenceAndCanvas(t *testing.T) {
	fixture := newControllerFixture(ThemeSystem)
	fixture.environment.dark = false

	fixture.controller.Show()
	window := fixture.created[0]
	if window.background != WindowCanvasColour(false) {
		t.Fatalf("initial background = %+v, want light canvas", window.background)
	}

	fixture.controller.ApplyThemePreference(ThemeDark)

	if len(fixture.applied) == 0 || fixture.applied[len(fixture.applied)-1] != ThemeDark {
		t.Fatalf("applied appearance = %v, want dark", fixture.applied)
	}

	if window.background != WindowCanvasColour(true) {
		t.Fatalf("background after dark = %+v, want dark canvas", window.background)
	}

	fixture.controller.ApplyThemePreference(ThemeLight)
	if window.background != WindowCanvasColour(false) {
		t.Fatalf("background after light = %+v, want light canvas", window.background)
	}

	fixture.environment.dark = true
	fixture.controller.ApplyThemePreference(ThemeSystem)

	if fixture.applied[len(fixture.applied)-1] != ThemeSystem {
		t.Fatalf("applied appearance = %v, want system", fixture.applied)
	}

	if window.background != WindowCanvasColour(true) {
		t.Fatalf("background after system = %+v, want dark canvas for the dark system", window.background)
	}
}

func TestControllerSystemThemeChangesRepaintTheCanvas(t *testing.T) {
	fixture := newControllerFixture(ThemeSystem)
	fixture.environment.dark = false

	fixture.controller.Show()
	window := fixture.created[0]

	fixture.environment.dark = true
	fixture.events.fire(events.Common.ThemeChanged)

	if window.background != WindowCanvasColour(true) {
		t.Fatalf("background after ThemeChanged = %+v, want dark canvas", window.background)
	}

	fixture.environment.dark = false
	fixture.events.fire(events.Common.ThemeChanged)

	if window.background != WindowCanvasColour(false) {
		t.Fatalf("background after second ThemeChanged = %+v, want light canvas", window.background)
	}
}

func TestControllerThemePreferenceOverridesSystemChanges(t *testing.T) {
	fixture := newControllerFixture(ThemeLight)
	fixture.environment.dark = true

	fixture.controller.Show()
	window := fixture.created[0]

	if window.background != WindowCanvasColour(false) {
		t.Fatalf("light preference background = %+v, want light canvas even on a dark system", window.background)
	}

	fixture.environment.dark = false
	fixture.events.fire(events.Common.ThemeChanged)

	if window.background != WindowCanvasColour(false) {
		t.Fatalf("light preference background after OS change = %+v, want light canvas", window.background)
	}
}

func TestControllerCloseStopsThemeListener(t *testing.T) {
	fixture := newControllerFixture(ThemeSystem)

	fixture.controller.Show()
	window := fixture.created[0]
	fixture.controller.Close()

	if fixture.events.stopped[events.Common.ThemeChanged] != 1 {
		t.Fatalf("ThemeChanged listener stops = %d, want 1", fixture.events.stopped[events.Common.ThemeChanged])
	}

	fixture.environment.dark = true
	fixture.events.fire(events.Common.ThemeChanged)

	if window.background != WindowCanvasColour(false) {
		t.Fatalf("background changed after Close: %+v", window.background)
	}
}

func TestControllerDoesNotCreateAWindowForSend(t *testing.T) {
	fixture := newControllerFixture(ThemeSystem)

	fixture.controller.Send(map[string]any{"type": "toggle-sidebar"})
	if len(fixture.created) != 0 {
		t.Fatalf("Send created %d windows, want none", len(fixture.created))
	}

	fixture.controller.Show()
	window := fixture.created[0]
	fixture.controller.Send(map[string]any{"type": "toggle-sidebar"})

	if len(window.emitted) != 1 || window.emitted[0].name != contract.AppCommandChannel {
		t.Fatalf("emitted = %+v, want one %s command", window.emitted, contract.AppCommandChannel)
	}

	encoded, err := json.Marshal(window.emitted[0].data)
	if err != nil {
		t.Fatalf("marshal command: %v", err)
	}

	if string(encoded) != `{"type":"toggle-sidebar"}` {
		t.Fatalf("command JSON = %s, want {\"type\":\"toggle-sidebar\"}", encoded)
	}
}

func TestControllerAppliesAPreferenceBeforeWindowCreation(t *testing.T) {
	fixture := newControllerFixture(ThemeSystem)
	fixture.environment.dark = false

	fixture.controller.ApplyThemePreference(ThemeDark)
	fixture.controller.Show()

	if len(fixture.applied) != 1 || fixture.applied[0] != ThemeDark {
		t.Fatalf("applied appearance = %v, want dark", fixture.applied)
	}

	if fixture.options[0].BackgroundColour != WindowCanvasColour(true) {
		t.Fatalf("window background = %+v, want dark canvas", fixture.options[0].BackgroundColour)
	}

	if fixture.options[0].Mac.Appearance != application.NSAppearanceNameDarkAqua {
		t.Fatalf("window appearance = %q, want dark Aqua", fixture.options[0].Mac.Appearance)
	}

	if fixture.controller.ThemePreference() != ThemeDark {
		t.Fatalf("ThemePreference() = %q, want dark", fixture.controller.ThemePreference())
	}
}

func TestControllerOwnsOnlyItsWindow(t *testing.T) {
	fixture := newControllerFixture(ThemeSystem)

	if fixture.controller.OwnsWindow(1) {
		t.Fatal("controller without a window owned id 1")
	}

	fixture.controller.Show()
	window := fixture.created[0]

	if !fixture.controller.OwnsWindow(window.ID()) {
		t.Fatal("controller did not own its own window id")
	}

	if fixture.controller.OwnsWindow(window.ID() + 999) {
		t.Fatal("controller owned another window id")
	}
}

func TestControllerUsesTheCurrentSystemDarknessWhenCreatingTheWindow(t *testing.T) {
	fixture := newControllerFixture(ThemeSystem)
	fixture.environment.dark = true

	fixture.controller.Show()

	if got := fixture.options[0].BackgroundColour; got != WindowCanvasColour(true) {
		t.Fatalf("created window background = %+v, want dark canvas", got)
	}
}

var _ RuntimeWindow = (*fakeWindow)(nil)
var _ EventSource = (*fakeEvents)(nil)
var _ DarkModeReader = (*fakeEnvironment)(nil)

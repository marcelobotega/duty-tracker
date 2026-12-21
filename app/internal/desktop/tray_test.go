package desktop

import (
	"errors"
	"fmt"
	"sync"
	"testing"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"
)

type fakeTrayRuntime struct {
	mu         sync.Mutex
	icon       []byte
	menu       *application.Menu
	menuCount  int
	click      func()
	rightClick func()
	openMenus  int
	destroyed  int
}

func (f *fakeTrayRuntime) SetTemplateIcon(icon []byte) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.icon = append([]byte(nil), icon...)
}

func (f *fakeTrayRuntime) SetMenu(menu *application.Menu) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.menu = menu
	f.menuCount++
}

func (f *fakeTrayRuntime) OnClick(handler func()) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.click = handler
}

func (f *fakeTrayRuntime) OnRightClick(handler func()) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.rightClick = handler
}

func (f *fakeTrayRuntime) OpenMenu() {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.openMenus++
}

func (f *fakeTrayRuntime) Destroy() {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.destroyed++
}

func (f *fakeTrayRuntime) snapshot() (menu *application.Menu, menuCount int, openMenus int, destroyed int, icon []byte) {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.menu, f.menuCount, f.openMenus, f.destroyed, append([]byte(nil), f.icon...)
}

func (f *fakeTrayRuntime) clickHandler() func() {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.click
}

func (f *fakeTrayRuntime) rightClickHandler() func() {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.rightClick
}

type fakeTicker struct {
	mu       sync.Mutex
	interval time.Duration
	ch       chan time.Time
	stopped  int
}

func (f *fakeTicker) Chan() <-chan time.Time { return f.ch }

func (f *fakeTicker) Stop() {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.stopped++
}

func (f *fakeTicker) snapshot() (time.Duration, int) {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.interval, f.stopped
}

type trayHarness struct {
	runtime     *fakeTrayRuntime
	ticker      *fakeTicker
	reads       int
	readMu      sync.Mutex
	current     CurrentOnCall
	readyMu     sync.Mutex
	updateReady bool
	actions     map[string]int
	actionsMu   sync.Mutex
	toggleCalls int
	toggleMu    sync.Mutex
}

func (h *trayHarness) readReady() bool {
	h.readyMu.Lock()
	defer h.readyMu.Unlock()

	return h.updateReady
}

func (h *trayHarness) setReady(ready bool) {
	h.readyMu.Lock()
	defer h.readyMu.Unlock()
	h.updateReady = ready
}

func newTrayHarness() *trayHarness {
	return &trayHarness{
		runtime: &fakeTrayRuntime{},
		ticker:  &fakeTicker{ch: make(chan time.Time, 1)},
		current: activeOnCall(),
		actions: map[string]int{},
	}
}

func (h *trayHarness) readCurrent() CurrentOnCall {
	h.readMu.Lock()
	defer h.readMu.Unlock()
	h.reads++
	return h.current
}

func (h *trayHarness) readCount() int {
	h.readMu.Lock()
	defer h.readMu.Unlock()
	return h.reads
}

func (h *trayHarness) options() TrayOptions {
	return TrayOptions{
		ReadCurrent:     h.readCurrent,
		ReadUpdateReady: h.readReady,
		Actions: TrayMenuActions{
			OpenApp: func() {
				h.actionsMu.Lock()
				defer h.actionsMu.Unlock()
				h.actions["openApp"]++
			},
			LogIncident: func(periodID int) {
				h.actionsMu.Lock()
				defer h.actionsMu.Unlock()
				h.actions["logIncident"] = periodID
			},
			Report: func(periodID int) {
				h.actionsMu.Lock()
				defer h.actionsMu.Unlock()
				h.actions["report"] = periodID
			},
			CheckForUpdates: func() {
				h.actionsMu.Lock()
				defer h.actionsMu.Unlock()
				h.actions["checkForUpdates"]++
			},
			ApplyUpdate: func() {
				h.actionsMu.Lock()
				defer h.actionsMu.Unlock()
				h.actions["applyUpdate"]++
			},
			Quit: func() {
				h.actionsMu.Lock()
				defer h.actionsMu.Unlock()
				h.actions["quit"]++
			},
		},
		ToggleWindow: func() {
			h.toggleMu.Lock()
			defer h.toggleMu.Unlock()
			h.toggleCalls++
		},
		NewTray: func() (TrayRuntime, error) { return h.runtime, nil },
		NewTicker: func(interval time.Duration) TrayTicker {
			h.ticker.mu.Lock()
			h.ticker.interval = interval
			h.ticker.mu.Unlock()
			return h.ticker
		},
	}
}

func waitUntil(t *testing.T, condition func() bool) {
	t.Helper()
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		if condition() {
			return
		}
		time.Sleep(time.Millisecond)
	}
	t.Fatal("condition was not met before the deadline")
}

func TestTrayUsesTheEmbeddedTemplateIconAndInitialMenu(t *testing.T) {
	harness := newTrayHarness()
	tray, err := CreateAppTray(harness.options())
	if err != nil {
		t.Fatalf("CreateAppTray: %v", err)
	}
	defer tray.Destroy()

	menu, menuCount, _, _, icon := harness.runtime.snapshot()
	if menu == nil || menuCount != 1 {
		t.Fatalf("initial menu installed %d times, want 1", menuCount)
	}
	if string(icon) != string(TrayIconPNG()) {
		t.Fatal("tray did not receive the embedded template icon bytes")
	}
	if menu.FindByLabel("On call until 12 Jan 14:00") == nil {
		t.Fatal("menu is missing the current status row")
	}
	if menu.FindByLabel("Log incident") == nil || !menu.FindByLabel("Log incident").Enabled() {
		t.Fatal("menu is missing an enabled Log incident row")
	}
}

func TestTrayLeftClickTogglesTheWindow(t *testing.T) {
	harness := newTrayHarness()
	tray, err := CreateAppTray(harness.options())
	if err != nil {
		t.Fatalf("CreateAppTray: %v", err)
	}
	defer tray.Destroy()

	harness.runtime.clickHandler()()

	harness.toggleMu.Lock()
	defer harness.toggleMu.Unlock()
	if harness.toggleCalls != 1 {
		t.Fatalf("left click toggled %d times, want 1", harness.toggleCalls)
	}
}

func TestTrayRightClickRefreshesThenOpensTheMenu(t *testing.T) {
	harness := newTrayHarness()
	tray, err := CreateAppTray(harness.options())
	if err != nil {
		t.Fatalf("CreateAppTray: %v", err)
	}
	defer tray.Destroy()

	harness.runtime.rightClickHandler()()

	if got := harness.readCount(); got != 2 {
		t.Fatalf("right click read current %d times, want initial + refresh = 2", got)
	}
	_, menuCount, openMenus, _, _ := harness.runtime.snapshot()
	if menuCount != 2 || openMenus != 1 {
		t.Fatalf("right click menuCount=%d openMenus=%d, want 2 and 1", menuCount, openMenus)
	}
}

func TestTrayRefreshesOnTheSixtySecondTicker(t *testing.T) {
	harness := newTrayHarness()
	tray, err := CreateAppTray(harness.options())
	if err != nil {
		t.Fatalf("CreateAppTray: %v", err)
	}
	defer tray.Destroy()

	interval, _ := harness.ticker.snapshot()
	if interval != TrayRefreshInterval || TrayRefreshInterval != 60*time.Second {
		t.Fatalf("ticker interval = %v, TrayRefreshInterval = %v, want 60s", interval, TrayRefreshInterval)
	}

	harness.readMu.Lock()
	harness.current = noneOnCall()
	harness.readMu.Unlock()
	harness.ticker.ch <- time.Now()

	waitUntil(t, func() bool { return harness.readCount() == 2 })
	menu, menuCount, _, _, _ := harness.runtime.snapshot()
	if menuCount != 2 {
		t.Fatalf("ticker refreshed menu %d times, want 2", menuCount)
	}
	if menu.FindByLabel("No on-call period") == nil {
		t.Fatal("ticker refresh did not install the new status row")
	}
}

func TestTrayFocusRefreshRebuildsTheMenu(t *testing.T) {
	harness := newTrayHarness()
	tray, err := CreateAppTray(harness.options())
	if err != nil {
		t.Fatalf("CreateAppTray: %v", err)
	}
	defer tray.Destroy()

	tray.Refresh()

	if got := harness.readCount(); got != 2 {
		t.Fatalf("focus refresh read current %d times, want 2", got)
	}
	_, menuCount, _, _, _ := harness.runtime.snapshot()
	if menuCount != 2 {
		t.Fatalf("focus refresh rebuilt menu %d times, want 2", menuCount)
	}
}

func TestTrayDestroyStopsTheTickerAndRemovesTheIcon(t *testing.T) {
	harness := newTrayHarness()
	tray, err := CreateAppTray(harness.options())
	if err != nil {
		t.Fatalf("CreateAppTray: %v", err)
	}

	tray.Destroy()
	tray.Destroy()

	_, stopped := harness.ticker.snapshot()
	if stopped != 1 {
		t.Fatalf("ticker stopped %d times, want 1", stopped)
	}
	_, menuCount, _, destroyed, _ := harness.runtime.snapshot()
	if destroyed != 1 {
		t.Fatalf("runtime destroyed %d times, want 1", destroyed)
	}
	before := menuCount
	harness.ticker.ch <- time.Now()
	time.Sleep(20 * time.Millisecond)
	_, after, _, _, _ := harness.runtime.snapshot()
	if after != before {
		t.Fatalf("destroyed tray refreshed menu from ticker: %d -> %d", before, after)
	}
}

func TestTrayDestroysAHalfBuiltIconWhenSetupFails(t *testing.T) {
	harness := newTrayHarness()
	options := harness.options()
	options.ReadCurrent = func() CurrentOnCall { panic("the store is gone") }

	_, err := CreateAppTray(options)
	if err == nil {
		t.Fatal("CreateAppTray succeeded despite the read failure")
	}
	if _, _, _, destroyed, _ := harness.runtime.snapshot(); destroyed != 1 {
		t.Fatalf("half-built tray destroyed %d times, want 1", destroyed)
	}
}

func TestTrayReadyUpdateSwapsTheIconAndRowThenReverts(t *testing.T) {
	harness := newTrayHarness()
	tray, err := CreateAppTray(harness.options())
	if err != nil {
		t.Fatalf("CreateAppTray: %v", err)
	}
	defer tray.Destroy()

	_, _, _, _, initialIcon := harness.runtime.snapshot()
	if string(initialIcon) != string(TrayIconPNG()) {
		t.Fatal("initial tray icon is not the plain template icon")
	}

	harness.setReady(true)
	tray.Refresh()
	menu, _, _, _, readyIcon := harness.runtime.snapshot()
	if string(readyIcon) != string(TrayUpdateIconPNG()) {
		t.Fatal("ready tray did not swap to the badge template icon")
	}
	if menu.FindByLabel("Restart & Apply Update…") == nil {
		t.Fatal("ready tray menu is missing the apply row")
	}

	harness.setReady(false)
	tray.Refresh()
	menu, _, _, _, revertedIcon := harness.runtime.snapshot()
	if string(revertedIcon) != string(TrayIconPNG()) {
		t.Fatal("tray did not revert to the plain template icon")
	}
	if menu.FindByLabel("Check for Updates…") == nil {
		t.Fatal("reverted tray menu is missing the check row")
	}
}

func TestTrayFactoryFailureFallsBackWithoutATray(t *testing.T) {
	options := newTrayHarness().options()
	options.NewTray = func() (TrayRuntime, error) { return nil, errors.New("no status bar here") }
	var logged string
	tray := CreateTrayOrReport(options, func(format string, args ...any) {
		logged = fmt.Sprintf(format, args...)
	})
	if tray != nil {
		t.Fatal("CreateTrayOrReport returned a tray after a factory error")
	}
	if logged == "" {
		t.Fatal("tray failure was not logged")
	}
}

package desktop

import (
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sync"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
)

// DataDirectoryName is the folder inside the framework data-home path that holds the database. The
// name is fixed so an existing installation keeps finding its data.
const DataDirectoryName = "Duty Tracker"

// DatabasePath appends Duty Tracker and the database file to the framework data-home path
// (~/Library/Application Support on macOS).
func DatabasePath(dataHome string) string {
	return filepath.Join(dataHome, DataDirectoryName, "duty-tracker.db")
}

// StartupOptions wires the startup ordering. RunStartup opens the store before any window exists
// and registers the after-launch hook that either creates the window or reports the failure once
// the run loop is live.
type StartupOptions struct {
	DatabasePath      string
	OpenStore         func(path string) (io.Closer, error)
	Events            EventSource
	CreateWindow      func()
	ShowFailureDialog func(quit func())
	Quit              func()
	Stderr            io.Writer
}

// RunStartup opens the store (creating its directory first). On success it returns the store and
// schedules CreateWindow for the application-finished-launching event. On failure it logs the
// underlying error to stderr, creates no window, returns nil, and schedules one Quit error dialog
// for that same event; calling Show before the run loop is live would stall macOS startup (#740).
func RunStartup(options StartupOptions) io.Closer {
	stderr := options.Stderr
	if stderr == nil {
		stderr = os.Stderr
	}

	if options.DatabasePath != "" {
		if err := os.MkdirAll(filepath.Dir(options.DatabasePath), 0o755); err != nil {
			return reportStartupFailure(options, stderr, fmt.Errorf("create data directory: %w", err))
		}
	}

	if options.OpenStore == nil {
		return reportStartupFailure(options, stderr, errors.New("store opener is required"))
	}

	store, err := options.OpenStore(options.DatabasePath)
	if err != nil {
		return reportStartupFailure(options, stderr, err)
	}
	if store == nil {
		return reportStartupFailure(options, stderr, errors.New("store opener returned nil"))
	}

	registerLaunchHook(options.Events, func() {
		if options.CreateWindow != nil {
			options.CreateWindow()
		}
	})

	return store
}

func reportStartupFailure(options StartupOptions, stderr io.Writer, err error) io.Closer {
	_, _ = fmt.Fprintf(stderr, "[startup] %s could not be opened: %v\n", options.DatabasePath, err)
	registerLaunchHook(options.Events, func() {
		if options.ShowFailureDialog != nil {
			options.ShowFailureDialog(func() {
				if options.Quit != nil {
					options.Quit()
				}
			})
		}
	})

	return nil
}

func registerLaunchHook(eventSource EventSource, callback func()) {
	if eventSource == nil {
		return
	}
	var once sync.Once
	eventSource.OnApplicationEvent(events.Mac.ApplicationDidFinishLaunching, func(*application.ApplicationEvent) {
		once.Do(callback)
	})
}

// MainWindowHooks are the main window events the shell reacts to.
type MainWindowHooks struct {
	OnFocus   func()
	OnClosing func()
}

// AttachMainWindowEvents subscribes the main window's focus and closing events.
func AttachMainWindowEvents(window RuntimeWindow, hooks MainWindowHooks) func() {
	if window == nil {
		return func() {
			// A nil window has nothing to unsubscribe.
		}
	}
	stopFocus := window.OnWindowEvent(events.Common.WindowFocus, func(*application.WindowEvent) {
		if hooks.OnFocus != nil {
			hooks.OnFocus()
		}
	})
	stopClosing := window.OnWindowEvent(events.Common.WindowClosing, func(*application.WindowEvent) {
		if hooks.OnClosing != nil {
			hooks.OnClosing()
		}
	})

	return func() {
		if stopFocus != nil {
			stopFocus()
		}
		if stopClosing != nil {
			stopClosing()
		}
	}
}

// TrayWindowHooks refreshes the tray whenever the window gains focus, and quits when the last
// window closes if the platform gave the app no tray to live in.
func TrayWindowHooks(tray *AppTray, quit func()) MainWindowHooks {
	return MainWindowHooks{
		OnFocus: func() {
			if tray != nil {
				tray.Refresh()
			}
		},
		OnClosing: func() {
			if tray == nil && quit != nil {
				quit()
			}
		},
	}
}

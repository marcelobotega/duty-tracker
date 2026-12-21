package desktop

import (
	_ "embed"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
)

// The in-app launch smoke flag and its isolated data-directory override (#769). The packaged
// bundle runs `--smoke` against a fresh temporary profile by default; `--smoke-data-dir` lets the
// packaged smoke rehearse a pre-existing database copy without ever touching the user's real store.
const (
	SmokeFlag        = "--smoke"
	SmokeDataDirFlag = "--smoke-data-dir"

	// SmokeResultEvent is the event the injected page script emits back to the Go shell. It is not
	// registered as a typed wire event because it is only emitted in smoke mode and never exposed
	// through window.api.
	SmokeResultEvent = "smoke:result"

	// SmokeTimeout bounds a whole packaged smoke run, including the first WKWebView load.
	SmokeTimeout = 90 * time.Second
)

//go:embed smoke.js
var smokeScript string

// SmokeArgs is the parsed smoke launch configuration.
type SmokeArgs struct {
	Enabled bool
	DataDir string
}

// ParseSmokeArgs scans the process arguments for the smoke flag and its optional isolated data
// directory, ignoring any unrelated macOS launch arguments. The override is only meaningful with
// --smoke, and never accepts a blank directory.
func ParseSmokeArgs(args []string) (SmokeArgs, error) {
	var result SmokeArgs

	for index := 0; index < len(args); index++ {
		arg := args[index]
		switch {
		case arg == SmokeFlag:
			result.Enabled = true
		case arg == SmokeDataDirFlag:
			if index+1 >= len(args) || strings.TrimSpace(args[index+1]) == "" {
				return SmokeArgs{}, errors.New("desktop: --smoke-data-dir requires a directory")
			}
			index++
			result.DataDir = args[index]
		case strings.HasPrefix(arg, SmokeDataDirFlag+"="):
			value := strings.TrimSpace(strings.TrimPrefix(arg, SmokeDataDirFlag+"="))
			if value == "" {
				return SmokeArgs{}, errors.New("desktop: --smoke-data-dir requires a directory")
			}
			result.DataDir = value
		}
	}

	if result.DataDir != "" && !result.Enabled {
		return SmokeArgs{}, errors.New("desktop: --smoke-data-dir requires --smoke")
	}

	return result, nil
}

// SmokeDataHome is the data-home root the smoke launch opens, with the database path inside it.
type SmokeDataHome struct {
	Root         string
	DatabasePath string
	Cleanup      func() error
}

// ResolveSmokeDataHome picks the isolated data home for a smoke launch. An explicit directory is
// used as-is and preserved (the caller owns it); the default creates a throwaway directory that
// Cleanup removes. Passing the real user data home as the explicit directory is refused so a
// smoke run can never destroy a real database by accident.
func ResolveSmokeDataHome(
	options SmokeArgs,
	realDataHome string,
	createTemp func(pattern string) (string, error),
) (SmokeDataHome, error) {
	if !options.Enabled {
		return SmokeDataHome{}, errors.New("desktop: smoke is not enabled")
	}

	if options.DataDir != "" {
		if realDataHome != "" {
			absExplicit, explicitErr := filepath.Abs(options.DataDir)
			absReal, realErr := filepath.Abs(realDataHome)
			if explicitErr == nil && realErr == nil &&
				filepath.Clean(absExplicit) == filepath.Clean(absReal) {
				return SmokeDataHome{}, errors.New(
					"desktop: --smoke-data-dir must be isolated from the real data directory",
				)
			}
		}

		return SmokeDataHome{
			Root:         options.DataDir,
			DatabasePath: DatabasePath(options.DataDir),
			Cleanup:      func() error { return nil },
		}, nil
	}

	if createTemp == nil {
		createTemp = func(pattern string) (string, error) {
			return os.MkdirTemp("", pattern)
		}
	}
	tempRoot, err := createTemp("duty-tracker-smoke-")
	if err != nil {
		return SmokeDataHome{}, err
	}
	if strings.TrimSpace(tempRoot) == "" {
		return SmokeDataHome{}, errors.New("desktop: smoke temp directory is empty")
	}

	root := tempRoot

	return SmokeDataHome{
		Root:         root,
		DatabasePath: DatabasePath(root),
		Cleanup:      func() error { return os.RemoveAll(root) },
	}, nil
}

// SmokeOutcome is what the page script reports back through SmokeResultEvent.
type SmokeOutcome struct {
	OK      bool           `json:"ok"`
	Stage   string         `json:"stage"`
	Message string         `json:"message"`
	Stages  []string       `json:"stages"`
	Details map[string]any `json:"details"`
}

// DecodeSmokeOutcome converts the event data delivered by Wails into the typed smoke result.
func DecodeSmokeOutcome(data any) (SmokeOutcome, error) {
	if data == nil {
		return SmokeOutcome{}, errors.New("desktop: smoke result is empty")
	}
	raw, err := json.Marshal(data)
	if err != nil {
		return SmokeOutcome{}, err
	}

	var outcome SmokeOutcome
	if err := json.Unmarshal(raw, &outcome); err != nil {
		return SmokeOutcome{}, err
	}
	if !outcome.OK && outcome.Stage == "" && outcome.Message == "" {
		return SmokeOutcome{}, errors.New("desktop: smoke result is not recognised")
	}

	return outcome, nil
}

// SmokeWindow is the main-window surface the smoke injection needs; *application.WebviewWindow
// satisfies it.
type SmokeWindow interface {
	OnWindowEvent(
		eventType events.WindowEventType,
		callback func(event *application.WindowEvent),
	) func()
	ExecJS(script string)
}

// AttachSmokeScript injects the page-driven smoke script on the main window's first navigation
// finish. The script then drives the real renderer bridge and Go bindings; a reload does not run
// it a second time.
func AttachSmokeScript(window SmokeWindow) func() {
	if window == nil {
		return func() {
			// A nil window has nothing to detach.
		}
	}

	var once sync.Once

	return window.OnWindowEvent(events.Mac.WebViewDidFinishNavigation, func(*application.WindowEvent) {
		once.Do(func() {
			window.ExecJS(smokeScript)
		})
	})
}

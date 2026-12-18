package desktop

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
)

func TestParseSmokeArgs(t *testing.T) {
	tests := []struct {
		name    string
		args    []string
		want    SmokeArgs
		wantErr bool
	}{
		{
			name: "no smoke flag",
			args: []string{"--some-mac-flag", "value"},
			want: SmokeArgs{},
		},
		{
			name: "smoke flag isolated by default",
			args: []string{"--smoke"},
			want: SmokeArgs{Enabled: true},
		},
		{
			name: "smoke flag with an explicit data directory",
			args: []string{"--smoke", "--smoke-data-dir", "/tmp/smoke-home"},
			want: SmokeArgs{Enabled: true, DataDir: "/tmp/smoke-home"},
		},
		{
			name: "smoke flag with an equals data directory",
			args: []string{"--smoke", "--smoke-data-dir=/tmp/smoke-home"},
			want: SmokeArgs{Enabled: true, DataDir: "/tmp/smoke-home"},
		},
		{
			name:    "data directory requires the smoke flag",
			args:    []string{"--smoke-data-dir=/tmp/smoke-home"},
			wantErr: true,
		},
		{
			name:    "data directory requires a value",
			args:    []string{"--smoke", "--smoke-data-dir"},
			wantErr: true,
		},
		{
			name:    "data directory refuses a blank value",
			args:    []string{"--smoke", "--smoke-data-dir="},
			wantErr: true,
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got, err := ParseSmokeArgs(tc.args)
			if tc.wantErr {
				if err == nil {
					t.Fatalf("ParseSmokeArgs(%v) = %+v, want error", tc.args, got)
				}
				return
			}
			if err != nil {
				t.Fatalf("ParseSmokeArgs(%v): %v", tc.args, err)
			}
			if got != tc.want {
				t.Errorf("ParseSmokeArgs(%v) = %+v, want %+v", tc.args, got, tc.want)
			}
		})
	}
}

func TestResolveSmokeDataHomeUsesATemporaryDirectoryByDefault(t *testing.T) {
	var pattern string
	home, err := ResolveSmokeDataHome(
		SmokeArgs{Enabled: true},
		"/Users/test/Library/Application Support",
		func(got string) (string, error) {
			pattern = got
			return t.TempDir(), nil
		},
	)
	if err != nil {
		t.Fatalf("ResolveSmokeDataHome: %v", err)
	}
	if !strings.HasPrefix(pattern, "duty-tracker-smoke-") {
		t.Errorf("temp pattern = %q, want duty-tracker-smoke- prefix", pattern)
	}
	wantDatabase := filepath.Join(home.Root, DataDirectoryName, "duty-tracker.db")
	if home.DatabasePath != wantDatabase {
		t.Errorf("DatabasePath = %q, want %q", home.DatabasePath, wantDatabase)
	}
	if err := home.Cleanup(); err != nil {
		t.Fatalf("cleanup: %v", err)
	}
	if _, err := os.Stat(home.Root); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("temporary smoke directory still exists after cleanup: %v", err)
	}
}

func TestResolveSmokeDataHomeUsesAndPreservesAnExplicitDirectory(t *testing.T) {
	root := t.TempDir()
	database := filepath.Join(root, DataDirectoryName, "duty-tracker.db")
	if err := os.MkdirAll(filepath.Dir(database), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(database, []byte("pre-existing"), 0o644); err != nil {
		t.Fatal(err)
	}

	home, err := ResolveSmokeDataHome(
		SmokeArgs{Enabled: true, DataDir: root},
		"/Users/test/Library/Application Support",
		func(string) (string, error) {
			t.Fatal("createTemp called for an explicit data dir")
			return "", nil
		},
	)
	if err != nil {
		t.Fatalf("ResolveSmokeDataHome: %v", err)
	}
	if home.DatabasePath != database {
		t.Errorf("DatabasePath = %q, want %q", home.DatabasePath, database)
	}
	if err := home.Cleanup(); err != nil {
		t.Fatalf("cleanup: %v", err)
	}
	contents, err := os.ReadFile(database)
	if err != nil || string(contents) != "pre-existing" {
		t.Errorf("explicit data directory changed after cleanup = %q, %v", contents, err)
	}
}

func TestResolveSmokeDataHomeRefusesTheRealDataDirectory(t *testing.T) {
	realHome := "/Users/test/Library/Application Support"
	_, err := ResolveSmokeDataHome(
		SmokeArgs{Enabled: true, DataDir: realHome},
		realHome,
		nil,
	)
	if err == nil || !strings.Contains(err.Error(), "isolated") {
		t.Fatalf("error = %v, want refusal to smoke the real data directory", err)
	}
}

func TestDecodeSmokeOutcome(t *testing.T) {
	outcome, err := DecodeSmokeOutcome(map[string]any{
		"ok":      false,
		"stage":   "earnings-total",
		"message": "grandTotal = 0.00",
		"stages":  []any{"window-ready", "period-created"},
		"details": map[string]any{"grandTotal": "0.00"},
	})
	if err != nil {
		t.Fatalf("DecodeSmokeOutcome: %v", err)
	}
	if outcome.OK || outcome.Stage != "earnings-total" || outcome.Message != "grandTotal = 0.00" {
		t.Errorf("outcome = %+v", outcome)
	}
	if len(outcome.Stages) != 2 || outcome.Stages[1] != "period-created" {
		t.Errorf("stages = %v", outcome.Stages)
	}

	if _, err := DecodeSmokeOutcome("nope"); err == nil {
		t.Error("DecodeSmokeOutcome accepted a non-object payload")
	}
}

type fakeSmokeWindow struct {
	navigation func(*application.WindowEvent)
	scripts    []string
	stopped    bool
}

func (w *fakeSmokeWindow) OnWindowEvent(
	eventType events.WindowEventType,
	callback func(*application.WindowEvent),
) func() {
	if eventType != events.Mac.WebViewDidFinishNavigation {
		panic("unexpected event type")
	}
	w.navigation = callback

	return func() { w.stopped = true }
}

func (w *fakeSmokeWindow) ExecJS(script string) {
	w.scripts = append(w.scripts, script)
}

func TestAttachSmokeScriptInjectsOnceOnNavigationFinished(t *testing.T) {
	window := &fakeSmokeWindow{}
	stop := AttachSmokeScript(window)
	if window.navigation == nil {
		t.Fatal("AttachSmokeScript did not subscribe to navigation finish")
	}

	window.navigation(nil)
	window.navigation(nil)

	if len(window.scripts) != 1 {
		t.Fatalf("ExecJS ran %d times, want once", len(window.scripts))
	}
	if !strings.Contains(window.scripts[0], "window.api") ||
		!strings.Contains(window.scripts[0], SmokeResultEvent) {
		t.Errorf("smoke script does not drive window.api and report %s", SmokeResultEvent)
	}

	stop()
	if !window.stopped {
		t.Error("stopping AttachSmokeScript did not release the window listener")
	}
}

func TestAttachSmokeScriptWithNilWindowReturnsNoop(t *testing.T) {
	stop := AttachSmokeScript(nil)
	if stop == nil {
		t.Fatal("AttachSmokeScript(nil) returned a nil stop function")
	}
	stop()
}

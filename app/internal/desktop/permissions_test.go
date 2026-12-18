package desktop

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/wailsapp/wails/v3/pkg/application"
)

func TestMainWindowPermissionsDenyAllFiveTypes(t *testing.T) {
	want := map[application.PermissionType]string{
		application.PermissionCamera:        "camera enforced by the framework media-capture delegate",
		application.PermissionMicrophone:    "microphone enforced by the framework media-capture delegate",
		application.PermissionGeolocation:   "geolocation denied by WebKit defaults while permissions.query misleadingly reports prompt",
		application.PermissionNotifications: "notifications denied by WebKit defaults while Notification.permission stays default",
		application.PermissionClipboardRead: "clipboard read denied by WebKit defaults without prompting",
	}

	permissions := WindowPermissions()
	if len(permissions) != len(want) {
		t.Fatalf("permissions map has %d entries, want %d", len(permissions), len(want))
	}

	for permission, reason := range want {
		t.Run(reason, func(t *testing.T) {
			got, ok := permissions[permission]
			if !ok {
				t.Fatalf("permissions map is missing %v", permission)
			}
			if got != application.PermissionDeny {
				t.Fatalf("permission %v = %v, want PermissionDeny", permission, got)
			}
		})
	}

	options := WindowOptions(ThemeSystem, false)
	if len(options.Permissions) != len(want) {
		t.Fatalf("WindowOptions.Permissions = %v, want the five-type deny map", options.Permissions)
	}
	for permission := range want {
		if options.Permissions[permission] != application.PermissionDeny {
			t.Errorf("WindowOptions permission %v = %v, want PermissionDeny", permission, options.Permissions[permission])
		}
	}
}

func TestInformationPlistKeepsMediaAndLocationUsageStringsOut(t *testing.T) {
	usageKeys := []string{
		"NSCameraUsageDescription",
		"NSMicrophoneUsageDescription",
		"NSLocationUsageDescription",
		"NSLocationWhenInUseUsageDescription",
		"NSLocationAlwaysUsageDescription",
		"NSLocationAlwaysAndWhenInUseUsageDescription",
	}

	for _, name := range []string{"Info.plist", "Info.dev.plist"} {
		t.Run(name+" stays free of camera, microphone and location usage strings", func(t *testing.T) {
			path := filepath.Join("..", "..", "build", "darwin", name)
			contents, err := os.ReadFile(path)
			if err != nil {
				t.Fatalf("read %s: %v", path, err)
			}
			plist := string(contents)
			for _, key := range usageKeys {
				if strings.Contains(plist, key) {
					t.Errorf("%s contains %s; media devices must never be exposed", name, key)
				}
			}
		})
	}
}

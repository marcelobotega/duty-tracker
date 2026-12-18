package desktop

import (
	"fmt"
	"strconv"
	"strings"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// ThemePreference is the three-state appearance preference stored in SQLite.
type ThemePreference string

// The three preferences the app stores. System lets macOS drive both the native chrome and the
// renderer's prefers-color-scheme media query; light and dark force them.
const (
	ThemeSystem ThemePreference = "system"
	ThemeLight  ThemePreference = "light"
	ThemeDark   ThemePreference = "dark"
)

// CanvasPalette mirrors the two --canvas values in frontend/src/assets/css/tokens.css. The parity
// test in window_canvas_test.go reads the stylesheet and keeps them equal.
type CanvasPalette struct {
	Light string
	Dark  string
}

// WindowCanvas is the resolved light and dark window background, one opaque colour per scheme.
var WindowCanvas = CanvasPalette{
	Light: "#f5f7f9",
	Dark:  "#171b1f",
}

// NormalizeThemePreference maps an unknown value to system, matching the store's fallback.
func NormalizeThemePreference(preference ThemePreference) ThemePreference {
	switch preference {
	case ThemeLight, ThemeDark:
		return preference
	default:
		return ThemeSystem
	}
}

// AppearanceName maps a preference to the AppKit standard appearance name. The empty string means
// nil on NSApp, which restores the system appearance.
//
// This is the app-owned appearance override (#742): a macOS-only cgo bridge applies the name to
// NSApp because Wails v3.1.0 exposes no runtime nativeTheme.themeSource analogue. No private
// AppKit calls are used.
func AppearanceName(preference ThemePreference) string {
	switch NormalizeThemePreference(preference) {
	case ThemeLight:
		return "NSAppearanceNameAqua"
	case ThemeDark:
		return "NSAppearanceNameDarkAqua"
	default:
		return ""
	}
}

// WindowCanvasHex resolves the canvas hex for a dark or light scheme.
func WindowCanvasHex(dark bool) string {
	if dark {
		return WindowCanvas.Dark
	}

	return WindowCanvas.Light
}

// ResolveWindowCanvasHex resolves the canvas hex from a preference and the OS's dark-mode state.
func ResolveWindowCanvasHex(preference ThemePreference, systemDark bool) string {
	switch NormalizeThemePreference(preference) {
	case ThemeLight:
		return WindowCanvasHex(false)
	case ThemeDark:
		return WindowCanvasHex(true)
	default:
		return WindowCanvasHex(systemDark)
	}
}

// WindowCanvasColour resolves the opaque RGBA window background for a dark or light scheme.
func WindowCanvasColour(dark bool) application.RGBA {
	return hexColour(WindowCanvasHex(dark))
}

// ResolveWindowCanvasColour resolves the window background from a preference and the OS state.
func ResolveWindowCanvasColour(preference ThemePreference, systemDark bool) application.RGBA {
	return hexColour(ResolveWindowCanvasHex(preference, systemDark))
}

func hexColour(hex string) application.RGBA {
	value := strings.TrimPrefix(hex, "#")
	if len(value) != 6 {
		panic(fmt.Sprintf("desktop: canvas colour %q is not #RRGGBB", hex))
	}

	channel := func(offset int) uint8 {
		parsed, err := strconv.ParseUint(value[offset:offset+2], 16, 8)
		if err != nil {
			panic(fmt.Sprintf("desktop: canvas colour %q is not #RRGGBB: %v", hex, err))
		}

		return uint8(parsed)
	}

	return application.NewRGB(channel(0), channel(2), channel(4))
}

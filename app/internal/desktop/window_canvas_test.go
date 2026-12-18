package desktop

import (
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// tokensPath is the renderer stylesheet the shell's canvas and title-bar contracts mirror.
func readTokens(t *testing.T) string {
	t.Helper()

	contents, err := os.ReadFile(filepath.Join("..", "..", "frontend", "src", "assets", "css", "tokens.css"))
	if err != nil {
		t.Fatalf("read tokens.css: %v", err)
	}

	return string(contents)
}

func TestWindowCanvasMirrorsTokens(t *testing.T) {
	tokens := readTokens(t)
	match := regexp.MustCompile(`(?i)--canvas\s*:\s*light-dark\(\s*(#[0-9a-f]{6})\s*,\s*(#[0-9a-f]{6})\s*\)`).
		FindStringSubmatch(tokens)
	if match == nil {
		t.Fatal("tokens.css no longer declares --canvas as one light-dark() pair of hexes")
	}

	if WindowCanvas.Light != match[1] || WindowCanvas.Dark != match[2] {
		t.Fatalf("WindowCanvas = %+v, tokens.css --canvas = light %s, dark %s", WindowCanvas, match[1], match[2])
	}
}

func TestWindowCanvasResolution(t *testing.T) {
	cases := []struct {
		name       string
		preference ThemePreference
		systemDark bool
		want       string
	}{
		{name: "system on light resolves light", preference: ThemeSystem, systemDark: false, want: WindowCanvas.Light},
		{name: "system on dark resolves dark", preference: ThemeSystem, systemDark: true, want: WindowCanvas.Dark},
		{name: "light ignores a dark system", preference: ThemeLight, systemDark: true, want: WindowCanvas.Light},
		{name: "dark ignores a light system", preference: ThemeDark, systemDark: false, want: WindowCanvas.Dark},
		{name: "unknown preference follows system", preference: ThemePreference("sepia"), systemDark: true, want: WindowCanvas.Dark},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := ResolveWindowCanvasHex(tc.preference, tc.systemDark); got != tc.want {
				t.Fatalf("ResolveWindowCanvasHex(%q, %v) = %q, want %q", tc.preference, tc.systemDark, got, tc.want)
			}
		})
	}
}

func TestWindowCanvasColoursAreOpaqueRGBAs(t *testing.T) {
	cases := []struct {
		dark bool
		want application.RGBA
	}{
		{dark: false, want: application.NewRGB(0xf5, 0xf7, 0xf9)},
		{dark: true, want: application.NewRGB(0x17, 0x1b, 0x1f)},
	}

	for _, tc := range cases {
		if got := WindowCanvasColour(tc.dark); got != tc.want {
			t.Errorf("WindowCanvasColour(%v) = %+v, want %+v", tc.dark, got, tc.want)
		}
	}
}

func TestWindowCanvasHex(t *testing.T) {
	if got := WindowCanvasHex(false); got != WindowCanvas.Light {
		t.Errorf("WindowCanvasHex(false) = %q, want %q", got, WindowCanvas.Light)
	}

	if got := WindowCanvasHex(true); got != WindowCanvas.Dark {
		t.Errorf("WindowCanvasHex(true) = %q, want %q", got, WindowCanvas.Dark)
	}
}

func TestAppearanceNames(t *testing.T) {
	cases := []struct {
		preference ThemePreference
		want       string
	}{
		{preference: ThemeSystem, want: ""},
		{preference: ThemeLight, want: "NSAppearanceNameAqua"},
		{preference: ThemeDark, want: "NSAppearanceNameDarkAqua"},
		{preference: ThemePreference("sepia"), want: ""},
	}

	for _, tc := range cases {
		t.Run(string(tc.preference), func(t *testing.T) {
			if got := AppearanceName(tc.preference); got != tc.want {
				t.Fatalf("AppearanceName(%q) = %q, want %q", tc.preference, got, tc.want)
			}
		})
	}
}

func TestWindowOptions(t *testing.T) {
	options := WindowOptions(ThemeDark, false)

	if options.Name != MainWindowName {
		t.Errorf("Name = %q, want %q", options.Name, MainWindowName)
	}

	if options.Title != AppName {
		t.Errorf("Title = %q, want %q", options.Title, AppName)
	}

	if options.Width != InitialWindowWidth || options.Height != InitialWindowHeight {
		t.Errorf("size = %dx%d, want %dx%d", options.Width, options.Height, InitialWindowWidth, InitialWindowHeight)
	}

	if options.MinWidth != MinWindowWidth || options.MinHeight != MinWindowHeight {
		t.Errorf("min size = %dx%d, want %dx%d", options.MinWidth, options.MinHeight, MinWindowWidth, MinWindowHeight)
	}

	if !options.Hidden {
		t.Error("Hidden = false, want true until the web view finishes loading")
	}

	if options.URL != "/" {
		t.Errorf("URL = %q, want /", options.URL)
	}

	if options.BackgroundColour != WindowCanvasColour(true) {
		t.Errorf("BackgroundColour = %+v, want the dark canvas", options.BackgroundColour)
	}

	if options.Mac.TitleBar != application.MacTitleBarHiddenInset {
		t.Errorf("Mac.TitleBar = %+v, want MacTitleBarHiddenInset", options.Mac.TitleBar)
	}

	if options.Mac.InvisibleTitleBarHeight != TitlebarHeight {
		t.Errorf("InvisibleTitleBarHeight = %d, want %d", options.Mac.InvisibleTitleBarHeight, TitlebarHeight)
	}

	if options.Mac.Appearance != application.NSAppearanceNameDarkAqua {
		t.Errorf("Mac.Appearance = %q, want %q", options.Mac.Appearance, application.NSAppearanceNameDarkAqua)
	}

	if options.Frameless {
		t.Error("Frameless = true, want false: the native title bar carries the traffic lights")
	}
}

func TestWindowOptionsSystemAppearanceAndCanvas(t *testing.T) {
	light := WindowOptions(ThemeSystem, false)
	if light.Mac.Appearance != application.DefaultAppearance {
		t.Errorf("system light Mac.Appearance = %q, want default", light.Mac.Appearance)
	}

	if light.BackgroundColour != WindowCanvasColour(false) {
		t.Errorf("system light background = %+v, want light canvas", light.BackgroundColour)
	}

	dark := WindowOptions(ThemeSystem, true)
	if dark.Mac.Appearance != application.DefaultAppearance {
		t.Errorf("system dark Mac.Appearance = %q, want default", dark.Mac.Appearance)
	}

	if dark.BackgroundColour != WindowCanvasColour(true) {
		t.Errorf("system dark background = %+v, want dark canvas", dark.BackgroundColour)
	}

	explicitLight := WindowOptions(ThemeLight, true)
	if explicitLight.Mac.Appearance != application.NSAppearanceNameAqua {
		t.Errorf("light Mac.Appearance = %q, want %q", explicitLight.Mac.Appearance, application.NSAppearanceNameAqua)
	}
}

func TestTitlebarHeightMatchesTokens(t *testing.T) {
	if TitlebarHeight != 44 {
		t.Fatalf("TitlebarHeight = %d, want 44", TitlebarHeight)
	}

	tokens := readTokens(t)
	declarations := regexp.MustCompile(`--titlebar-height\s*:\s*([^;}]+)`).FindAllStringSubmatch(tokens, -1)
	if len(declarations) != 1 {
		t.Fatalf("--titlebar-height declared %d times in tokens.css, want once", len(declarations))
	}

	got := strings.TrimSpace(declarations[0][1])
	if got != "44px" {
		t.Fatalf("tokens.css --titlebar-height = %q, want 44px (equal to TitlebarHeight %d)", got, TitlebarHeight)
	}
}

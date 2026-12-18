package desktop

import "github.com/wailsapp/wails/v3/pkg/application"

const (
	// AppName is the macOS application and standard About panel name.
	AppName = "Duty Tracker"
	// MainWindowName gives the main window a non-empty Wails name, which the trusted-sender check
	// relies on (#737).
	MainWindowName = "main"

	// TitlebarHeight is the one shared 44 px title-bar contract. The parity test reads
	// --titlebar-height from frontend/src/assets/css/tokens.css and proves the two agree.
	TitlebarHeight = 44

	// InitialWindowWidth and InitialWindowHeight are the starting window size.
	InitialWindowWidth  = 1280
	InitialWindowHeight = 800
	// MinWindowWidth and MinWindowHeight are the minimum window size.
	MinWindowWidth  = 960
	MinWindowHeight = 640
)

// WindowOptions is the one main-window description.
//
// The macOS chrome uses Wails' MacTitleBarHiddenInset preset with a 44 pt invisible drag band,
// which meets the 44 px CSS band at 1x. Accepted deviation (#742): the preset places the traffic
// lights at 18/19 pt instead of Electron's 18/15 pt — 1 pt right and 4 pt lower. No private AppKit
// traffic-light calls are used. The window stays hidden until the web view finishes loading.
func WindowOptions(preference ThemePreference, systemDark bool) application.WebviewWindowOptions {
	preference = NormalizeThemePreference(preference)

	return application.WebviewWindowOptions{
		Name:             MainWindowName,
		Title:            AppName,
		Width:            InitialWindowWidth,
		Height:           InitialWindowHeight,
		MinWidth:         MinWindowWidth,
		MinHeight:        MinWindowHeight,
		Hidden:           true,
		URL:              "/",
		BackgroundColour: ResolveWindowCanvasColour(preference, systemDark),
		Permissions:      WindowPermissions(),
		Mac: application.MacWindow{
			TitleBar:                application.MacTitleBarHiddenInset,
			InvisibleTitleBarHeight: TitlebarHeight,
			Appearance:              appearanceForPreference(preference),
		},
	}
}

func appearanceForPreference(preference ThemePreference) application.MacAppearanceType {
	switch NormalizeThemePreference(preference) {
	case ThemeLight:
		return application.NSAppearanceNameAqua
	case ThemeDark:
		return application.NSAppearanceNameDarkAqua
	default:
		return application.DefaultAppearance
	}
}

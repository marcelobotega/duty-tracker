package domain

// ThemePreference is the three-state appearance preference stored in the settings table.
type ThemePreference string

// The three theme preferences the app stores.
const (
	ThemeSystem ThemePreference = "system"
	ThemeLight  ThemePreference = "light"
	ThemeDark   ThemePreference = "dark"
)

// IsThemePreference reports whether text names one of the three stored preferences.
func IsThemePreference(text string) bool {
	switch ThemePreference(text) {
	case ThemeSystem, ThemeLight, ThemeDark:
		return true
	default:
		return false
	}
}

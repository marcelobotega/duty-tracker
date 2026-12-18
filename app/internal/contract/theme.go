package contract

// ThemeSettings is the three-state appearance preference: system, light or dark.
type ThemeSettings struct {
	Preference string `json:"preference"`
}

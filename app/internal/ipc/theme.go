package ipc

import (
	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/usecase"
)

// ThemeService is the bound service for the theme namespace: theme:get and theme:set.
type ThemeService struct {
	get func() (contract.ThemeSettings, error)
	set func(contract.ThemeSettings) (contract.ThemeSettings, error)
}

// NewThemeService wires the theme use cases to the settings repository and the applier seam.
func NewThemeService(settings usecase.ThemeRepository, applyTheme usecase.ThemeApplier) *ThemeService {
	return &ThemeService{
		get: usecase.GetTheme(settings),
		set: usecase.SetTheme(settings, applyTheme),
	}
}

// Get answers theme:get.
func (s *ThemeService) Get() (contract.ThemeSettings, error) {
	return Execute("theme:get", struct{}{}, nil, func(struct{}) (contract.ThemeSettings, error) {
		return s.get()
	})
}

// Set persists the preference and applies it in the same turn.
func (s *ThemeService) Set(input contract.ThemeSettings) (contract.ThemeSettings, error) {
	return Execute("theme:set", input, validateThemeSettings, func(input contract.ThemeSettings) (contract.ThemeSettings, error) {
		return s.set(input)
	})
}

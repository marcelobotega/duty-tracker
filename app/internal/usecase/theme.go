package usecase

import (
	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
)

// ThemeReader reads the stored appearance preference.
type ThemeReader interface {
	ReadTheme() (domain.ThemePreference, error)
}

// ThemeWriter writes the stored appearance preference.
type ThemeWriter interface {
	ThemeReader
	WriteTheme(preference domain.ThemePreference) error
}

// ThemeApplier applies the preference to the native chrome and window canvas.
type ThemeApplier func(preference domain.ThemePreference)

// ThemeRepository is everything the theme operations need from the store.
type ThemeRepository = ThemeWriter

// GetTheme answers the stored preference, defaulting to system.
func GetTheme(settings ThemeReader) func() (contract.ThemeSettings, error) {
	return func() (contract.ThemeSettings, error) {
		preference, err := settings.ReadTheme()
		if err != nil {
			return contract.ThemeSettings{}, err
		}

		return contract.ThemeSettings{Preference: string(preference)}, nil
	}
}

// SetTheme persists the preference and applies it in the same turn.
func SetTheme(settings ThemeWriter, apply ThemeApplier) func(contract.ThemeSettings) (contract.ThemeSettings, error) {
	return func(input contract.ThemeSettings) (contract.ThemeSettings, error) {
		preference := domain.ThemePreference(input.Preference)
		if err := settings.WriteTheme(preference); err != nil {
			return contract.ThemeSettings{}, err
		}
		if apply != nil {
			apply(preference)
		}

		return contract.ThemeSettings{Preference: string(preference)}, nil
	}
}

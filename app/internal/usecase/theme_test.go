package usecase

import (
	"testing"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
)

type fakeThemeSettings struct {
	preference domain.ThemePreference
}

func (s *fakeThemeSettings) ReadTheme() (domain.ThemePreference, error) {
	if s.preference == "" {
		return domain.ThemeSystem, nil
	}

	return s.preference, nil
}

func (s *fakeThemeSettings) WriteTheme(preference domain.ThemePreference) error {
	s.preference = preference

	return nil
}

func TestThemeUseCases(t *testing.T) {
	t.Run("answers system before anything is stored", func(t *testing.T) {
		settings := &fakeThemeSettings{}

		got, err := GetTheme(settings)()
		if err != nil {
			t.Fatal(err)
		}
		if got != (contract.ThemeSettings{Preference: "system"}) {
			t.Errorf("theme = %+v", got)
		}
	})

	t.Run("writes the preference and applies it in the same turn", func(t *testing.T) {
		settings := &fakeThemeSettings{}
		applied := []domain.ThemePreference{}
		set := SetTheme(settings, func(preference domain.ThemePreference) {
			applied = append(applied, preference)
		})

		got, err := set(contract.ThemeSettings{Preference: "dark"})
		if err != nil {
			t.Fatal(err)
		}
		if got != (contract.ThemeSettings{Preference: "dark"}) {
			t.Errorf("theme = %+v", got)
		}
		if settings.preference != domain.ThemeDark {
			t.Errorf("stored = %q, want dark", settings.preference)
		}
		if len(applied) != 1 || applied[0] != domain.ThemeDark {
			t.Errorf("applied = %v", applied)
		}
	})
}

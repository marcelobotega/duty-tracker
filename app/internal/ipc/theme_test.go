package ipc

import (
	"testing"

	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
)

func TestThemeOperations(t *testing.T) {
	newFixture := func(t *testing.T) (*SetupService, *ThemeService, func() []domain.ThemePreference, func() *string) {
		t.Helper()
		setup := newFakeSetup()
		settings := newFakeSettings()
		setup.settings = settings
		applied := []domain.ThemePreference{}
		apply := func(preference domain.ThemePreference) {
			applied = append(applied, preference)
		}
		setupService := NewSetupService(
			setup,
			setup,
			fixedClockAt(t, "2026-01-05T13:00:00Z"),
			settings,
			apply,
			SetupLifecycle{},
		)
		themeService := NewThemeService(settings, apply)

		return setupService, themeService, func() []domain.ThemePreference { return applied }, func() *string {
			pref, err := settings.ReadTheme()
			if err != nil {
				t.Fatalf("read stored theme: %v", err)
			}
			text := string(pref)

			return &text
		}
	}

	t.Run("answers system for a store the migrations just seeded", func(t *testing.T) {
		_, theme, applied, _ := newFixture(t)

		got, err := theme.Get()
		if err != nil {
			t.Fatal(err)
		}
		if got != (contract.ThemeSettings{Preference: "system"}) {
			t.Errorf("theme = %+v", got)
		}
		if len(applied()) != 0 {
			t.Errorf("applied = %v, want none", applied())
		}
	})

	t.Run("writes the preference and applies it in the same turn", func(t *testing.T) {
		_, theme, applied, stored := newFixture(t)

		got, err := theme.Set(contract.ThemeSettings{Preference: "dark"})
		if err != nil {
			t.Fatal(err)
		}
		if got != (contract.ThemeSettings{Preference: "dark"}) {
			t.Errorf("theme = %+v", got)
		}
		if value := stored(); value == nil || *value != "dark" {
			t.Errorf("stored theme = %v, want dark", value)
		}
		if calls := applied(); len(calls) != 1 || calls[0] != domain.ThemeDark {
			t.Errorf("applied = %v, want [dark]", calls)
		}
		readBack, err := theme.Get()
		if err != nil || readBack.Preference != "dark" {
			t.Errorf("theme:get = (%+v, %v), want dark", readBack, err)
		}
	})

	t.Run("keeps system as system", func(t *testing.T) {
		_, theme, applied, _ := newFixture(t)

		if _, err := theme.Set(contract.ThemeSettings{Preference: "dark"}); err != nil {
			t.Fatal(err)
		}
		got, err := theme.Set(contract.ThemeSettings{Preference: "system"})
		if err != nil {
			t.Fatal(err)
		}
		if got.Preference != "system" {
			t.Errorf("theme = %+v", got)
		}
		if calls := applied(); len(calls) != 2 || calls[1] != domain.ThemeSystem {
			t.Errorf("applied = %v", calls)
		}
	})

	t.Run("rewrites the preference without a relaunch", func(t *testing.T) {
		_, theme, applied, stored := newFixture(t)

		if _, err := theme.Set(contract.ThemeSettings{Preference: "dark"}); err != nil {
			t.Fatal(err)
		}
		got, err := theme.Set(contract.ThemeSettings{Preference: "light"})
		if err != nil {
			t.Fatal(err)
		}
		if got.Preference != "light" {
			t.Errorf("theme = %+v", got)
		}
		if value := stored(); value == nil || *value != "light" {
			t.Errorf("stored theme = %v, want light", value)
		}
		if calls := applied(); len(calls) != 2 || calls[1] != domain.ThemeLight {
			t.Errorf("applied = %v", calls)
		}
	})

	t.Run("refuses a value outside the three states and applies nothing", func(t *testing.T) {
		_, theme, applied, stored := newFixture(t)

		_, err := theme.Set(contract.ThemeSettings{Preference: "sepia"})
		refusal := appError(t, err)
		if refusal.Code != "VALIDATION_FAILED" || refusal.Message != domain.ValidationFailedMessage ||
			len(refusal.Details) != 1 || refusal.Details[0].Field != "preference" ||
			refusal.Details[0].Message != themePreferenceOptions {
			t.Errorf("refusal = %+v", refusal)
		}
		if value := stored(); value == nil || *value != "system" {
			t.Errorf("stored theme = %v, want system", value)
		}
		if len(applied()) != 0 {
			t.Errorf("applied = %v, want none", applied())
		}
	})

	t.Run("follows the store back to system when a reset clears the recorded preference", func(t *testing.T) {
		setup, theme, applied, stored := newFixture(t)

		if _, err := theme.Set(contract.ThemeSettings{Preference: "dark"}); err != nil {
			t.Fatal(err)
		}
		if _, err := setup.Reset(); err != nil {
			t.Fatal(err)
		}
		if value := stored(); value == nil || *value != "system" {
			t.Errorf("stored theme = %v, want system", value)
		}
		if calls := applied(); len(calls) != 2 || calls[len(calls)-1] != domain.ThemeSystem {
			t.Errorf("applied = %v, want last system", calls)
		}
	})
}

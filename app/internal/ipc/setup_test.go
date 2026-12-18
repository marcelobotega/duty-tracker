package ipc

import (
	"testing"

	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
)

func TestSetupOperations(t *testing.T) {
	t.Run("asks a store the migrations just seeded for the first run", func(t *testing.T) {
		setup := newFakeSetup()
		service := NewSetupService(
			setup,
			setup,
			fixedClockAt(t, "2026-01-05T13:00:00Z"),
			newFakeSettings(),
			func(domain.ThemePreference) {},
			SetupLifecycle{},
		)

		got, err := service.Status()
		if err != nil {
			t.Fatal(err)
		}
		if got.Completed || got.CompletedAt != nil {
			t.Errorf("status = %+v, want first run", got)
		}
	})

	t.Run("records the minute the wizard was dealt with, and stops asking", func(t *testing.T) {
		setup := newFakeSetup()
		service := NewSetupService(
			setup,
			setup,
			fixedClockAt(t, "2026-01-05T13:00:00Z"),
			newFakeSettings(),
			func(domain.ThemePreference) {},
			SetupLifecycle{},
		)

		got, err := service.Complete()
		if err != nil {
			t.Fatal(err)
		}
		if !got.Completed || got.CompletedAt == nil || *got.CompletedAt != profileStamp {
			t.Errorf("complete status = %+v", got)
		}
		again, err := service.Status()
		if err != nil {
			t.Fatal(err)
		}
		if !again.Completed || again.CompletedAt == nil || *again.CompletedAt != profileStamp {
			t.Errorf("status after complete = %+v", again)
		}

		record, err := setup.Read()
		if err != nil || record.CompletedAt == nil || *record.CompletedAt != profileStamp {
			t.Errorf("stored setup = %+v, err=%v", record, err)
		}
	})

	t.Run("calls a store that already holds history set up, record or no record", func(t *testing.T) {
		setup := newFakeSetup()
		setup.seeded = false
		service := NewSetupService(
			setup,
			setup,
			fixedClockAt(t, "2026-01-05T13:00:00Z"),
			newFakeSettings(),
			func(domain.ThemePreference) {},
			SetupLifecycle{},
		)

		got, err := service.Status()
		if err != nil {
			t.Fatal(err)
		}
		if !got.Completed || got.CompletedAt != nil {
			t.Errorf("status = %+v, want completed with no record", got)
		}
	})

	t.Run("notifies the shell lifecycle on completion and reset", func(t *testing.T) {
		setup := newFakeSetup()
		events := []string{}
		service := NewSetupService(
			setup,
			setup,
			fixedClockAt(t, "2026-01-05T13:00:00Z"),
			newFakeSettings(),
			func(domain.ThemePreference) {},
			SetupLifecycle{
				OnComplete: func() { events = append(events, "complete") },
				OnReset:    func() { events = append(events, "reset") },
			},
		)

		if _, err := service.Complete(); err != nil {
			t.Fatal(err)
		}
		if _, err := service.Reset(); err != nil {
			t.Fatal(err)
		}
		if len(events) != 2 || events[0] != "complete" || events[1] != "reset" {
			t.Fatalf("lifecycle events = %v, want [complete reset]", events)
		}
	})

	t.Run("takes the record and the history back to the seed on reset and reapplies theme", func(t *testing.T) {
		setup := newFakeSetup()
		settings := newFakeSettings()
		setup.settings = settings
		applied := []domain.ThemePreference{}
		service := NewSetupService(
			setup,
			setup,
			fixedClockAt(t, "2026-01-05T13:00:00Z"),
			settings,
			func(preference domain.ThemePreference) {
				applied = append(applied, preference)
			},
			SetupLifecycle{},
		)
		setup.seeded = false
		if _, err := service.Complete(); err != nil {
			t.Fatal(err)
		}
		if err := settings.WriteTheme(domain.ThemeDark); err != nil {
			t.Fatal(err)
		}

		got, err := service.Reset()
		if err != nil {
			t.Fatal(err)
		}
		if got.Completed || got.CompletedAt != nil {
			t.Errorf("reset status = %+v, want first run", got)
		}
		if len(applied) != 1 || applied[0] != domain.ThemeSystem {
			t.Errorf("applied = %v, want [system]", applied)
		}

		record, err := setup.Read()
		if err != nil || record.CompletedAt != nil {
			t.Errorf("setup after reset = %+v, err=%v", record, err)
		}
		seedOnly, err := setup.HoldsOnlySeed()
		if err != nil || !seedOnly {
			t.Errorf("holdsOnlySeed = (%v, %v), want true", seedOnly, err)
		}
	})
}

package store

import (
	"errors"
	"testing"
)

func TestCalendarSyncRunRoundTripsAfterReopen(t *testing.T) {
	temp := newTempStore(t)
	store := temp.open()
	want := CalendarSyncRun{RanAt: "2026-01-15T11:00", Imported: 2, Updated: 3, Skipped: 4}
	if err := store.Settings.WriteCalendarSyncRun(want); err != nil {
		t.Fatalf("write sync run: %v", err)
	}
	temp.close()
	store = temp.open()

	got, err := store.Settings.ReadCalendarSyncRun()
	if err != nil || got != want {
		t.Fatalf("read sync run = %+v, %v; want %+v", got, err, want)
	}
}

func TestCalendarSyncRunDefaultsToZeroOnFreshStore(t *testing.T) {
	store := newTempStore(t).open()
	got, err := store.Settings.ReadCalendarSyncRun()
	if err != nil || got != (CalendarSyncRun{}) {
		t.Fatalf("read sync run = %+v, %v; want zero summary", got, err)
	}
}

func TestCalendarSyncRunRejectsNonNumericCount(t *testing.T) {
	store := newTempStore(t).open()
	if _, err := store.Database.Run(
		"INSERT INTO app_setting (key, value) VALUES ('calendar_sync_imported', 'many')",
	); err != nil {
		t.Fatal(err)
	}
	if _, err := store.Settings.ReadCalendarSyncRun(); err == nil {
		t.Fatal("read sync run error = nil, want invalid integer error")
	}
}

func TestCalendarSyncRunReadReturnsDatabaseError(t *testing.T) {
	store := newTempStore(t).open()
	failure := errors.New("settings read failed")
	repository := newSettingsRepository(failingCalendarSyncSettingsDatabase{
		Database: store.Database,
		getErr:   failure,
	})
	if _, err := repository.ReadCalendarSyncRun(); err != failure {
		t.Fatalf("read sync run error = %v, want %v", err, failure)
	}
}

func TestCalendarSyncRunReadSkipsRowsWithoutValue(t *testing.T) {
	store := newTempStore(t).open()
	repository := newSettingsRepository(failingCalendarSyncSettingsDatabase{
		Database:     store.Database,
		missingValue: true,
	})
	if got, err := repository.ReadCalendarSyncRun(); err != nil || got != (CalendarSyncRun{}) {
		t.Fatalf("read sync run = %+v, %v; want empty summary", got, err)
	}
}

func TestCalendarSyncRunWriteReturnsDatabaseError(t *testing.T) {
	store := newTempStore(t).open()
	failure := errors.New("settings write failed")
	repository := newSettingsRepository(failingCalendarSyncSettingsDatabase{
		Database: store.Database,
		runErr:   failure,
	})
	if err := repository.WriteCalendarSyncRun(CalendarSyncRun{RanAt: "2026-01-15T11:00"}); err != failure {
		t.Fatalf("write sync run error = %v, want %v", err, failure)
	}
}

type failingCalendarSyncSettingsDatabase struct {
	Database
	getErr       error
	runErr       error
	missingValue bool
}

func (d failingCalendarSyncSettingsDatabase) Get(sql string, parameters ...SqlParameter) (Row, bool, error) {
	if d.getErr != nil {
		return Row{}, false, d.getErr
	}
	if d.missingValue {
		return Row{}, true, nil
	}
	return d.Database.Get(sql, parameters...)
}

func (d failingCalendarSyncSettingsDatabase) Run(sql string, parameters ...SqlParameter) (WriteResult, error) {
	if d.runErr != nil {
		return WriteResult{}, d.runErr
	}
	return d.Database.Run(sql, parameters...)
}

func TestSettingsRepository(t *testing.T) {
	t.Run("answers system for a store that has never recorded a preference", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()

		theme, err := store.Settings.ReadTheme()
		if err != nil {
			t.Fatalf("read theme: %v", err)
		}
		if theme != ThemeSystem {
			t.Fatalf("theme = %q, want %q", theme, ThemeSystem)
		}
	})

	t.Run("stores the preference as text and reads it back across a reopen", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()

		if err := store.Settings.WriteTheme(ThemeDark); err != nil {
			t.Fatalf("write theme: %v", err)
		}

		temp.close()
		store = temp.open()

		theme, err := store.Settings.ReadTheme()
		if err != nil {
			t.Fatalf("read theme: %v", err)
		}
		if theme != ThemeDark {
			t.Fatalf("theme = %q, want %q", theme, ThemeDark)
		}

		row, ok, err := store.Database.Get("SELECT value FROM app_setting WHERE key = 'theme_preference'")
		if err != nil || !ok {
			t.Fatalf("read setting row = (%v, %v)", ok, err)
		}
		if got := mustString(t, row, "value"); got != "dark" {
			t.Errorf("stored theme = %q, want dark", got)
		}
	})

	t.Run("replaces an earlier preference rather than colliding on the key", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()

		if err := store.Settings.WriteTheme(ThemeDark); err != nil {
			t.Fatalf("write dark: %v", err)
		}
		if err := store.Settings.WriteTheme(ThemeLight); err != nil {
			t.Fatalf("write light: %v", err)
		}

		theme, err := store.Settings.ReadTheme()
		if err != nil {
			t.Fatalf("read theme: %v", err)
		}
		if theme != ThemeLight {
			t.Fatalf("theme = %q, want %q", theme, ThemeLight)
		}
	})

	t.Run("keeps system as system, never the scheme it currently resolves to", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()

		if err := store.Settings.WriteTheme(ThemeDark); err != nil {
			t.Fatalf("write dark: %v", err)
		}
		if err := store.Settings.WriteTheme(ThemeSystem); err != nil {
			t.Fatalf("write system: %v", err)
		}

		theme, err := store.Settings.ReadTheme()
		if err != nil {
			t.Fatalf("read theme: %v", err)
		}
		if theme != ThemeSystem {
			t.Fatalf("theme = %q, want %q", theme, ThemeSystem)
		}
	})

	t.Run("forgets the preference when the store is reset to its first-run state", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()

		if err := store.Settings.WriteTheme(ThemeDark); err != nil {
			t.Fatalf("write theme: %v", err)
		}
		if err := store.State.ResetToSeed(); err != nil {
			t.Fatalf("reset to seed: %v", err)
		}

		theme, err := store.Settings.ReadTheme()
		if err != nil {
			t.Fatalf("read theme: %v", err)
		}
		if theme != ThemeSystem {
			t.Fatalf("theme = %q, want %q", theme, ThemeSystem)
		}
	})

	t.Run("answers automatic updates on for a store that has never recorded the switch", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()

		enabled, err := store.Settings.ReadAutoUpdate()
		if err != nil {
			t.Fatalf("read auto update: %v", err)
		}
		if !enabled {
			t.Fatal("auto update = false, want true")
		}
	})

	t.Run("stores the automatic-updates switch as text and reads it back across a reopen", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()

		if err := store.Settings.WriteAutoUpdate(false); err != nil {
			t.Fatalf("write auto update false: %v", err)
		}

		temp.close()
		store = temp.open()

		enabled, err := store.Settings.ReadAutoUpdate()
		if err != nil {
			t.Fatalf("read auto update: %v", err)
		}
		if enabled {
			t.Fatal("auto update = true, want false")
		}

		row, ok, err := store.Database.Get("SELECT value FROM app_setting WHERE key = 'automatic_updates'")
		if err != nil || !ok {
			t.Fatalf("read setting row = (%v, %v)", ok, err)
		}
		if got := mustString(t, row, "value"); got != "false" {
			t.Errorf("stored auto update = %q, want false", got)
		}

		if err := store.Settings.WriteAutoUpdate(true); err != nil {
			t.Fatalf("write auto update true: %v", err)
		}
		enabled, err = store.Settings.ReadAutoUpdate()
		if err != nil {
			t.Fatalf("read auto update true: %v", err)
		}
		if !enabled {
			t.Fatal("auto update = false, want true")
		}
	})

	t.Run("answers the default for switch text this build does not know", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()

		if _, err := store.Database.Run(
			"INSERT INTO app_setting (key, value) VALUES ('automatic_updates', 'sometimes')",
		); err != nil {
			t.Fatalf("insert setting: %v", err)
		}

		enabled, err := store.Settings.ReadAutoUpdate()
		if err != nil {
			t.Fatalf("read auto update: %v", err)
		}
		if !enabled {
			t.Fatal("auto update = false, want default true")
		}
	})

	t.Run("answers the default for text this build does not know", func(t *testing.T) {
		temp := newTempStore(t)
		store := temp.open()

		if _, err := store.Database.Run(
			"INSERT INTO app_setting (key, value) VALUES ('theme_preference', 'sepia')",
		); err != nil {
			t.Fatalf("insert setting: %v", err)
		}

		theme, err := store.Settings.ReadTheme()
		if err != nil {
			t.Fatalf("read theme: %v", err)
		}
		if theme != ThemeSystem {
			t.Fatalf("theme = %q, want default %q", theme, ThemeSystem)
		}
	})
}

package store

import (
	"fmt"
	"strconv"

	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
	"github.com/marcelorodrigo/duty-tracker/app/internal/usecase"
)

// ThemePreference is the stored three-state theme choice.
type ThemePreference = domain.ThemePreference

// CalendarSyncRun is the stored summary of the last calendar sync attempt.
type CalendarSyncRun = usecase.CalendarSyncRun

// The three theme preferences the app stores.
const (
	ThemeSystem = domain.ThemeSystem
	ThemeLight  = domain.ThemeLight
	ThemeDark   = domain.ThemeDark
)

const (
	themeSettingKey         = "theme_preference"
	autoUpdateSettingKey    = "automatic_updates"
	calendarSyncRanAtKey    = "calendar_sync_ran_at"
	calendarSyncImportedKey = "calendar_sync_imported"
	calendarSyncUpdatedKey  = "calendar_sync_updated"
	calendarSyncSkippedKey  = "calendar_sync_skipped"
	settingReadSQL          = "SELECT value FROM app_setting WHERE key = ?"
	settingUpsertSQL        = `INSERT INTO app_setting (key, value) VALUES (?, ?)
		 ON CONFLICT (key) DO UPDATE SET value = excluded.value`
)

// SettingsRepository reads and writes the app_setting key-value table.
type SettingsRepository interface {
	ReadTheme() (ThemePreference, error)
	WriteTheme(preference ThemePreference) error

	// ReadAutoUpdate reports whether automatic updates are on; on unless the user turned them off.
	ReadAutoUpdate() (bool, error)
	WriteAutoUpdate(enabled bool) error
	ReadCalendarSyncRun() (CalendarSyncRun, error)
	WriteCalendarSyncRun(run CalendarSyncRun) error
}

func newSettingsRepository(database Database) SettingsRepository {
	return &settingsRepository{database: database}
}

type settingsRepository struct {
	database Database
}

func (r *settingsRepository) ReadTheme() (ThemePreference, error) {
	row, ok, err := r.database.Get(settingReadSQL, themeSettingKey)
	if err != nil {
		return ThemeSystem, err
	}
	if !ok {
		return ThemeSystem, nil
	}
	stored, ok := row.String("value")
	if !ok {
		return ThemeSystem, nil
	}

	switch preference := ThemePreference(stored); preference {
	case ThemeSystem, ThemeLight, ThemeDark:
		return preference, nil
	default:
		return ThemeSystem, nil
	}
}

func (r *settingsRepository) WriteTheme(preference ThemePreference) error {
	_, err := r.database.Run(settingUpsertSQL, themeSettingKey, string(preference))

	return err
}

func (r *settingsRepository) ReadAutoUpdate() (bool, error) {
	row, ok, err := r.database.Get(settingReadSQL, autoUpdateSettingKey)
	if err != nil {
		return true, err
	}
	if !ok {
		return true, nil
	}
	stored, ok := row.String("value")
	if !ok {
		return true, nil
	}

	return stored != "false", nil
}

func (r *settingsRepository) WriteAutoUpdate(enabled bool) error {
	value := "false"
	if enabled {
		value = "true"
	}
	_, err := r.database.Run(settingUpsertSQL, autoUpdateSettingKey, value)

	return err
}

func (r *settingsRepository) ReadCalendarSyncRun() (CalendarSyncRun, error) {
	run := CalendarSyncRun{}
	for _, key := range calendarSyncRunKeys {
		row, ok, err := r.database.Get(settingReadSQL, key)
		if err != nil {
			return CalendarSyncRun{}, err
		}
		if !ok {
			continue
		}
		value, ok := row.String("value")
		if !ok {
			continue
		}
		if key == calendarSyncRanAtKey {
			run.RanAt = value
			continue
		}
		count, err := strconv.Atoi(value)
		if err != nil {
			return CalendarSyncRun{}, fmt.Errorf("calendar sync setting %q is not an integer: %w", key, err)
		}
		switch key {
		case calendarSyncImportedKey:
			run.Imported = count
		case calendarSyncUpdatedKey:
			run.Updated = count
		case calendarSyncSkippedKey:
			run.Skipped = count
		}
	}

	return run, nil
}

func (r *settingsRepository) WriteCalendarSyncRun(run CalendarSyncRun) error {
	settings := [][2]string{
		{calendarSyncRanAtKey, run.RanAt},
		{calendarSyncImportedKey, strconv.Itoa(run.Imported)},
		{calendarSyncUpdatedKey, strconv.Itoa(run.Updated)},
		{calendarSyncSkippedKey, strconv.Itoa(run.Skipped)},
	}
	return r.database.Transaction(func() error {
		for _, setting := range settings {
			if _, err := r.database.Run(settingUpsertSQL, setting[0], setting[1]); err != nil {
				return err
			}
		}
		return nil
	})
}

var calendarSyncRunKeys = [...]string{
	calendarSyncRanAtKey, calendarSyncImportedKey, calendarSyncUpdatedKey, calendarSyncSkippedKey,
}

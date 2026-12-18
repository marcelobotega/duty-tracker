package store

import "github.com/marcelorodrigo/duty-tracker/app/internal/domain"

// ThemePreference is the stored three-state theme choice.
type ThemePreference = domain.ThemePreference

// The three theme preferences the app stores.
const (
	ThemeSystem = domain.ThemeSystem
	ThemeLight  = domain.ThemeLight
	ThemeDark   = domain.ThemeDark
)

const (
	themeSettingKey      = "theme_preference"
	autoUpdateSettingKey = "automatic_updates"
)

// SettingsRepository reads and writes the app_setting key-value table.
type SettingsRepository interface {
	ReadTheme() (ThemePreference, error)
	WriteTheme(preference ThemePreference) error

	// ReadAutoUpdate reports whether automatic updates are on; on unless the user turned them off.
	ReadAutoUpdate() (bool, error)
	WriteAutoUpdate(enabled bool) error
}

func newSettingsRepository(database Database) SettingsRepository {
	return &settingsRepository{database: database}
}

type settingsRepository struct {
	database Database
}

func (r *settingsRepository) ReadTheme() (ThemePreference, error) {
	row, ok, err := r.database.Get(
		"SELECT value FROM app_setting WHERE key = ?", themeSettingKey,
	)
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
	_, err := r.database.Run(
		`INSERT INTO app_setting (key, value) VALUES (?, ?)
		 ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
		themeSettingKey, string(preference),
	)

	return err
}

func (r *settingsRepository) ReadAutoUpdate() (bool, error) {
	row, ok, err := r.database.Get(
		"SELECT value FROM app_setting WHERE key = ?", autoUpdateSettingKey,
	)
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
	_, err := r.database.Run(
		`INSERT INTO app_setting (key, value) VALUES (?, ?)
		 ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
		autoUpdateSettingKey, value,
	)

	return err
}

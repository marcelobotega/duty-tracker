import type { ThemePreference } from '../../../contract/theme'
import { isThemePreference } from '../../../contract/theme'
import type { Database } from '../database'

export interface SettingsRepository {
  readTheme(): ThemePreference

  writeTheme(preference: ThemePreference): void

  /** Whether automatic updates are on; on unless the user turned them off. */
  readAutoUpdate(): boolean

  writeAutoUpdate(enabled: boolean): void
}

const THEME = 'theme_preference'
const AUTO_UPDATE = 'automatic_updates'

const DEFAULT_THEME: ThemePreference = 'system'

export function createSettingsRepository(database: Database): SettingsRepository {
  return {
    readTheme: () => {
      const stored = database.get<{ value: string }>(
        'SELECT value FROM app_setting WHERE key = ?',
        THEME
      )?.value

      return isThemePreference(stored) ? stored : DEFAULT_THEME
    },

    writeTheme(preference) {
      database.run(
        `INSERT INTO app_setting (key, value) VALUES (?, ?)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
        THEME,
        preference
      )
    },

    readAutoUpdate: () => {
      const stored = database.get<{ value: string }>(
        'SELECT value FROM app_setting WHERE key = ?',
        AUTO_UPDATE
      )?.value

      return stored !== 'false'
    },

    writeAutoUpdate(enabled) {
      database.run(
        `INSERT INTO app_setting (key, value) VALUES (?, ?)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
        AUTO_UPDATE,
        enabled ? 'true' : 'false'
      )
    }
  }
}

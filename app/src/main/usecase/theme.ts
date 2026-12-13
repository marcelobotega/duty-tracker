import type { ThemePreference, ThemeSettings } from '../../contract/theme'

/** The appearance preference (#612), read and written in one module. */
export interface ThemeReader {
  readTheme(): ThemePreference
}

export interface ThemeWriter extends ThemeReader {
  writeTheme(preference: ThemePreference): void
}

export type ThemeApplier = (preference: ThemePreference) => void

/** What the theme operations need from the store; `store.settings` satisfies it. */
export type ThemeRepository = ThemeWriter

export function getTheme(settings: ThemeReader) {
  return (): ThemeSettings => ({ preference: settings.readTheme() })
}

export function setTheme(settings: ThemeWriter, apply: ThemeApplier) {
  return ({ preference }: ThemeSettings): ThemeSettings => {
    settings.writeTheme(preference)
    apply(preference)

    return { preference }
  }
}

/** The theme operations as the handler map reads them, wired to the store and the applier. */
export function createThemeHandlers(settings: ThemeRepository, applyTheme: ThemeApplier) {
  return {
    'theme:get': getTheme(settings),
    'theme:set': setTheme(settings, applyTheme)
  }
}

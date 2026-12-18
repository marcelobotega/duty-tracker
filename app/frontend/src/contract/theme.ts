import type { ThemeSettings as GeneratedThemeSettings } from '../../bindings/github.com/marcelorodrigo/duty-tracker/app/internal/contract/index.js'

/** The three appearance preferences the Settings control offers. */
export const THEME_PREFERENCES = ['system', 'light', 'dark'] as const

export type ThemePreference = (typeof THEME_PREFERENCES)[number]

export type ThemeSettings = GeneratedThemeSettings

export function isThemePreference(value: string | undefined): value is ThemePreference {
  return value !== undefined && (THEME_PREFERENCES as readonly string[]).includes(value)
}

import { z } from 'zod'

export const themePreferenceSchema = z.enum(['system', 'light', 'dark'])

export type ThemePreference = z.infer<typeof themePreferenceSchema>

export const themeSettingsSchema = z.object({ preference: themePreferenceSchema })

export type ThemeSettings = z.infer<typeof themeSettingsSchema>

export function isThemePreference(value: string | undefined): value is ThemePreference {
  return value !== undefined && themePreferenceSchema.safeParse(value).success
}

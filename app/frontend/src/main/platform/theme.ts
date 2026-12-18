import { nativeTheme } from 'electron'
import type { ThemePreference } from '~/contract/theme'
import { windowCanvas } from './window-canvas'

export function applyThemePreference(preference: ThemePreference): void {
  nativeTheme.themeSource = preference
}

export function currentWindowCanvas(): string {
  return windowCanvas(nativeTheme.shouldUseDarkColors)
}

export function onThemeUpdated(listener: (canvas: string) => void): () => void {
  const handler = (): void => {
    listener(currentWindowCanvas())
  }

  nativeTheme.on('updated', handler)

  return () => {
    nativeTheme.off('updated', handler)
  }
}

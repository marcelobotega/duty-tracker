import { isThemePreference, type ThemePreference } from '~/contract/theme'
import { api, call } from '~/api'

/**
 * The renderer's half of the theme preference (`docs/design/tokens.md` § The scheme switch).
 *
 * The attribute is the switch: `<html data-color-scheme="system|light|dark">` and `color-scheme` +
 * `light-dark()` do the rest. The renderer never resolves `system` into a scheme — that would put a
 * second answer beside the one `nativeTheme` already gives the window frame — so both the launch
 * read and the Settings control (#612) write the *preference* here and nothing else.
 */
export function writeColorScheme(
  preference: ThemePreference,
  root: HTMLElement = document.documentElement
): void {
  root.dataset.colorScheme = preference
}

/** The window's first paint: the stored preference, read over IPC, written as an attribute. */
export async function readColorScheme(root: HTMLElement = document.documentElement): Promise<void> {
  const { preference } = await call(() => api().theme.get())

  writeColorScheme(isThemePreference(preference) ? preference : 'system', root)
}

import { defineMutation, defineQueryOptions, useMutation, useQueryCache } from '@pinia/colada'
import { isThemePreference, type ThemePreference, type ThemeSettings } from '~/contract/theme'
import { api, call, reportFailure } from '~/api'
import { writeColorScheme } from '~/color-scheme'
import { QUERY_KEYS } from '~/queries/keys'
import { nextGeneration, reconcileWrite } from '~/utils/mutationGuard'

/**
 * The one appearance preference (#612). The read is what the Settings control shows; the write is
 * `theme:set`, which main applies to `nativeTheme` in the same turn.
 *
 * The write also rewrites `<html data-color-scheme>` — from the preference the operation answered,
 * never a scheme of the renderer's own — so the pane and the window chrome change together. No
 * success toast: the control's own checked state is the confirmation.
 */
export const themeQuery = defineQueryOptions({
  key: QUERY_KEYS.theme.root(),
  query: () => call(() => api().theme.get())
})

export const useSetTheme = defineMutation(() => {
  const queryCache = useQueryCache()
  const key = QUERY_KEYS.theme.root()

  return useMutation({
    onMutate: () => ({
      previous: queryCache.getQueryData<ThemeSettings>(key) ?? null,
      generation: nextGeneration(key)
    }),
    mutation: (preference: ThemePreference) => call(() => api().theme.set({ preference })),
    onSuccess: (settings: ThemeSettings, _preference: ThemePreference, context) => {
      reconcileWrite(queryCache, key, context.generation, { confirmed: settings })
      writeColorScheme(isThemePreference(settings.preference) ? settings.preference : 'system')
    },
    onError: (error: unknown, _preference: ThemePreference, context) => {
      reconcileWrite(queryCache, key, context.generation, { previous: context.previous })
      reportFailure(error, 'The appearance could not be changed')
    }
  })
})

import { useQuery } from '@pinia/colada'
import { computed, type ComputedRef } from 'vue'
import { isThemePreference, type ThemePreference } from '~/contract/theme'
import { themeQuery, useSetTheme } from '~/queries/theme'

export interface UseAppearanceResult {
  /** The stored preference, or `system` while the read has not answered. */
  preference: ComputedRef<ThemePreference>
  /** A write in flight, so the control holds rather than sends a second choice. */
  saving: ComputedRef<boolean>
  error: ComputedRef<Error | null>
  choose: (preference: ThemePreference) => Promise<void>
}

/**
 * Settings → Profile's `Appearance` control (#612). The three states are the contract's; the
 * composable is the pane's one door to the read and the write, so the control names a preference
 * and never a colour or a resolved scheme.
 */
export function useAppearance(): UseAppearanceResult {
  const { state, data } = useQuery(() => ({ ...themeQuery }))
  const { mutateAsync, isLoading } = useSetTheme()

  return {
    preference: computed<ThemePreference>(() => {
      const stored = data.value?.preference

      return isThemePreference(stored) ? stored : 'system'
    }),
    saving: computed(() => isLoading.value),
    error: computed(() => (state.value.error as Error | null) ?? null),
    async choose(preference: ThemePreference): Promise<void> {
      try {
        await mutateAsync(preference)
      } catch {
        // Reported by the mutation; the control keeps the stored choice, which the cache restored.
      }
    }
  }
}

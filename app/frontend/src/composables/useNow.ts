import { useQuery } from '@pinia/colada'
import { computed, onScopeDispose } from 'vue'
import { CLOCK_REFRESH_INTERVAL_MS, nowQuery } from '~/queries/clock'

/**
 * What "now" is, according to the main process: the Amsterdam wall clock to the minute. A screen
 * asks for this instead of building a `Date`, because the renderer may not read the clock and the
 * business zone is the only one the app means.
 *
 * The minute is re-read while the screen is open (`CLOCK_REFRESH_INTERVAL_MS`), because a period's
 * status changes when the clock crosses a boundary and the home screen can be open across it.
 */
export function useNow() {
  const { data, isPending, error, refetch } = useQuery(() => ({ ...nowQuery }))

  const timer = setInterval(() => {
    void refetch()
  }, CLOCK_REFRESH_INTERVAL_MS)

  onScopeDispose(() => {
    clearInterval(timer)
  })

  return {
    /** `null` until the answer arrives, so a caller never labels a period against a guessed time. */
    now: computed(() => data.value?.now ?? null),
    pending: computed(() => isPending.value),
    /** A clock that could not be read: without it nothing can be labelled, so a screen shows it. */
    error: computed(() => error.value ?? null),
    /** Re-reads the clock after a refusal. Takes no argument, so a click handler cannot hand it
     * `refetch`'s `throwOnError` by accident. */
    retry: async (): Promise<void> => {
      await refetch()
    }
  }
}

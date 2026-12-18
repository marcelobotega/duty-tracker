import { useQuery } from '@pinia/colada'
import { computed } from 'vue'
import type { SetupStatus } from '~/contract/setup'
import { setupStatusQuery, useCompleteSetup, useResetSetup } from '~/queries/setup'

/**
 * What the shell asks before it decides what to render (#504): whether the first-run wizard is due, and
 * the two writes that change the answer.
 *
 * The status is the store's answer, not a flag in the window, so a reset makes the wizard due again
 * without anything here having to remember that. The screen never reaches for a mutation itself: this
 * composable is the one door to the two writes, as `useProfile` is for the profile's.
 */
export function useSetup() {
  const { data: status, isPending, error, refetch } = useQuery(() => ({ ...setupStatusQuery }))

  const { mutateAsync: complete, asyncStatus: completeStatus } = useCompleteSetup()
  const { mutateAsync: reset, asyncStatus: resetStatus } = useResetSetup()

  return {
    /** `undefined` until the first answer arrives, so the shell never guesses which screen to show. */
    status: computed<SetupStatus | undefined>(() => status.value),
    pending: computed(() => isPending.value && status.value === undefined),
    error: computed(() => error.value ?? null),
    /** The writes in flight, so a screen can hold its buttons rather than send twice. */
    completing: computed(() => completeStatus.value === 'loading'),
    resetting: computed(() => resetStatus.value === 'loading'),
    complete,
    reset,
    /** Re-reads after a refusal. Takes no argument, so a click handler cannot pass `refetch`'s. */
    retry: async (): Promise<void> => {
      await refetch()
    }
  }
}

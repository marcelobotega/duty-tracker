import { useQuery } from '@pinia/colada'
import { computed, toValue, type MaybeRefOrGetter } from 'vue'
import { onCallPeriodQuery } from '~/queries/onCallPeriods'

/** One period with its holidays, for the detail screen and the form an edit starts from. */
export function useOnCallPeriod(periodId: MaybeRefOrGetter<number>) {
  const { state, data: period, isPending, refetch } = useQuery(() => ({
    ...onCallPeriodQuery(toValue(periodId))
  }))

  // `isPending` is the first answer, not the current request: a background refetch (a write landed,
  // the window regained focus) keeps the data on screen, and the form built from it stays mounted
  // with the field errors it is showing. A spinner on every refetch would throw those away.
  const pending = computed(() => isPending.value)
  const error = computed(() => (state.value.error as Error | null) ?? null)

  return { period, pending, error, refetch }
}

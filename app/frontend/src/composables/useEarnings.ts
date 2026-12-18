import { useQuery } from '@pinia/colada'
import { computed, toValue, type MaybeRefOrGetter } from 'vue'
import { earningsQuery } from '~/queries/earnings'

/**
 * One period's earnings (#502): the standby lines, the incident lines and the grand total. The id is
 * read through a getter, because the earnings screen is a child route: navigating to another period's
 * earnings reuses the component, and a captured number would keep pricing the period that left.
 */
export function useEarnings(periodId: MaybeRefOrGetter<number>) {
  const {
    state: earningsState,
    data: earnings,
    asyncStatus,
    refetch
  } = useQuery(() => ({ ...earningsQuery(toValue(periodId)) }))

  const pending = computed(() => asyncStatus.value === 'loading')
  const error = computed(() => earningsState.value.error as Error | null)

  return { earnings, pending, error, refetch }
}

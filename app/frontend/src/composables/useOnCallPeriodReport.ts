import { useQuery } from '@pinia/colada'
import { computed, toValue, type MaybeRefOrGetter } from 'vue'
import { onCallPeriodReportQuery } from '~/queries/onCallPeriodReport'

/**
 * One period's MyHR report (#502): its day entries, its holidays and the grouped overtime lines. The
 * id comes through a getter for the same reason `useEarnings` takes one — the screen is a child
 * route, reused when the period in the address changes.
 */
export function useOnCallPeriodReport(periodId: MaybeRefOrGetter<number>) {
  const {
    state: reportState,
    data: report,
    asyncStatus,
    refetch
  } = useQuery(() => ({ ...onCallPeriodReportQuery(toValue(periodId)) }))

  const pending = computed(() => asyncStatus.value === 'loading')
  const error = computed(() => reportState.value.error as Error | null)

  return { report, pending, error, refetch }
}

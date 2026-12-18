import { useQuery } from '@pinia/colada'
import { computed } from 'vue'
import type { Holiday } from '~/contract/on-call-period'
import { rethrowFieldFailure } from '~/api'
import { holidaysQuery, useSaveHolidays } from '~/queries/holidays'

export function useHolidays(periodId: number) {
  const {
    state: holidaysState,
    data: holidays,
    asyncStatus: holidaysStatus,
    refetch: fetchHolidays
  } = useQuery(() => ({ ...holidaysQuery(periodId) }))

  const pending = computed(() => holidaysStatus.value === 'loading')
  const error = computed(() => (holidaysState.value.error as Error | null) ?? null)

  const { mutateAsync: saveHolidaysMutation, isLoading: savePending } = useSaveHolidays()

  /**
   * Replaces the period's holiday set whole, as the operation does. A failure is either a toast
   * (the mutation reports it) or a failure that names the rows, which the caller catches and maps
   * onto the rows it submitted.
   */
  async function saveHolidays(updated: Holiday[]): Promise<void> {
    try {
      await saveHolidaysMutation({ periodId, holidays: updated })
    } catch (error) {
      // The rows are the form's input: a failure that names one is rethrown with its details, and any
      // other refusal was toasted when the mutation settled.
      rethrowFieldFailure(error)
    }
  }

  return {
    holidays,
    pending,
    savePending,
    error,
    fetchHolidays,
    saveHolidays
  }
}

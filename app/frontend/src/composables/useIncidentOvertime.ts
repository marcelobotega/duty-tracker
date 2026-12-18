import { useQuery } from '@pinia/colada'
import { computed } from 'vue'
import { incidentOvertimeQuery } from '~/queries/incidents'

/**
 * One incident's calculated overtime, for the summary the period detail prints under its row
 * (#501). A read, not a mutation: a refusal is the row's to show, so it is returned rather than
 * toasted — an incident wholly inside working hours is a valid row the calculation will not price.
 */
export function useIncidentOvertime(incidentId: number) {
  const { state, data: overtime, asyncStatus } = useQuery(() => ({
    ...incidentOvertimeQuery(incidentId)
  }))

  return {
    overtime,
    pending: computed(() => asyncStatus.value === 'loading'),
    error: computed(() => (state.value.error as Error | null) ?? null)
  }
}

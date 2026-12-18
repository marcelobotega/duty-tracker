import { useQuery } from '@pinia/colada'
import { computed } from 'vue'
import type { CompensationRateInput } from '~/contract/compensation-rate'
import {
  compensationRatesQuery,
  useCreateCompensationRate,
  useUpdateCompensationRate
} from '~/queries/compensationRates'
import { buildPivotRows, type PivotRow } from '~/utils/compensation'

export function useCompensationRates() {
  const {
    state: ratesState,
    data,
    asyncStatus
  } = useQuery(() => ({ ...compensationRatesQuery }))

  const pivotRows = computed<PivotRow[]>(() => {
    if (!data.value?.content) {
      return []
    }

    return buildPivotRows(data.value.content)
  })

  const pending = computed(() => asyncStatus.value === 'loading')
  const error = computed(() => (ratesState.value.error as Error | null) ?? null)

  const { mutateAsync } = useUpdateCompensationRate()
  const { mutateAsync: createRate } = useCreateCompensationRate()

  async function updateRate(id: number, percentage: string): Promise<void> {
    const target = (data.value?.content ?? []).find((rate) => rate.id === id)

    if (target === undefined) {
      // The row the cell was rendered from is no longer in the table, so nothing was written. The
      // cell has to hear that: a resolved save closes its input and drops what was typed.
      throw new Error('The allowance table no longer holds that slot.')
    }

    // Every refusal has to reach the cell, not only one that names the percentage: a resolved save
    // closes the cell's input and drops what was typed. A failure that names the field carries its
    // `details`; the rest were toasted when the mutation settled, and the cell prints the message
    // too.
    await mutateAsync({ id, percentage, label: target.label })
  }

  /**
   * Adds a slot. Unlike an edit, a create's refusals all belong to the add form: the duplicate the
   * table's unique index answers names the slot the form is filling in, and no input can carry it,
   * so the failure is rethrown for the form to print rather than swallowed here.
   */
  async function addRate(input: CompensationRateInput): Promise<void> {
    await createRate(input)
  }

  return { data, pivotRows, pending, error, updateRate, addRate }
}

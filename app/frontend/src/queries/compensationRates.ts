import { defineMutation, defineQueryOptions, useMutation, useQueryCache } from '@pinia/colada'
import type { CompensationRateList } from '~/contract/compensation-rate'
import type { OperationInput } from '~/contract/operations'
import { api, call, isApiError, reportFailure, reportSuccess } from '~/api'
import { invalidateCalculations } from '~/queries/calculations'
import { QUERY_KEYS } from '~/queries/keys'
import { nextGeneration, reconcileWrite } from '~/utils/mutationGuard'

export const compensationRatesQuery = defineQueryOptions({
  key: QUERY_KEYS.compensationRates.root(),
  query: () => call(() => api().compensationRates.list({ page: 0, size: 100 }))
})

export interface UpdateCompensationRateVars {
  id: number
  label: string
  /** The exact decimal the column keeps, `'50.0000'`. */
  percentage: string
}

export const useUpdateCompensationRate = defineMutation(() => {
  const queryCache = useQueryCache()

  const key = QUERY_KEYS.compensationRates.root()

  return useMutation({
    onMutate: (vars: UpdateCompensationRateVars) => {
      // A read already on its way could answer after this edit and overwrite it; stop it first, so
      // the snapshot below is the value this write is responsible for restoring.
      queryCache.cancelQueries({ key, exact: true })

      const previous = queryCache.getQueryData<CompensationRateList>(key)

      if (previous) {
        const content = previous.content.map((rate) =>
          rate.id === vars.id ? { ...rate, percentage: vars.percentage } : rate
        )
        queryCache.setQueryData(key, { ...previous, content })
      }

      return { previous: previous ?? null, generation: nextGeneration(key) }
    },
    mutation: (vars: UpdateCompensationRateVars) =>
      call(() =>
        api().compensationRates.update({
          id: vars.id,
          label: vars.label,
          percentage: vars.percentage
        })
      ),
    onError: (error: unknown, _vars: UpdateCompensationRateVars, context) => {
      reconcileWrite(queryCache, key, context.generation, { previous: context.previous })
      reportFailure(error, 'Failed to save allowance rate')
    },
    onSuccess: (_rate: unknown, _vars: UpdateCompensationRateVars, context) => {
      // The mutation answers one row, not the page the cache holds; the refetch is what confirms it.
      reconcileWrite(queryCache, key, context.generation)
      reportSuccess('Saved')
      invalidateCalculations(queryCache)
    }
  })
})

export type CreateCompensationRateVars = OperationInput<'compensationRates:create'>

/**
 * A create answers one row, so the cached page is marked stale rather than patched: the new slot's
 * place among the 72 is the list operation's ordering, not this mutation's guess. That is also what
 * the period's create does — a creating write holds no optimistic value, so there is no earlier
 * value for `reconcileWrite` to restore and no generation to settle.
 *
 * A refusal that names a field (`VALIDATION_FAILED`) belongs to the add form that sent it and is
 * rethrown there. The duplicate the table's unique index answers names no field, so the toast here
 * carries the operation's message — the day type and the slot — and the form prints the same sentence beside
 * the inputs it is about, which is where a person looks after pressing Add.
 */
export const useCreateCompensationRate = defineMutation(() => {
  const queryCache = useQueryCache()

  const key = QUERY_KEYS.compensationRates.root()

  return useMutation({
    mutation: (vars: CreateCompensationRateVars) =>
      call(() => api().compensationRates.create(vars)),
    onSuccess: () => {
      void queryCache.invalidateQueries({ key, exact: true })
      reportSuccess('Allowance slot added')
      invalidateCalculations(queryCache)
    },
    onError: (error: unknown) => {
      // The duplicate names the slot the add form is filling in, and the form prints that in its own
      // words; toasting the operation's spelling of it as well would say one thing twice.
      if (isApiError(error) && error.code === 'DUPLICATE_COMPENSATION_RATE') {
        return
      }

      reportFailure(error, 'Failed to add allowance slot')
    }
  })
})

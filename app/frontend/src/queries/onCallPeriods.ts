import { defineMutation, defineQueryOptions, useMutation, useQueryCache } from '@pinia/colada'
import type { OnCallPeriod, OnCallPeriodList } from '~/contract/on-call-period'
import type { OperationInput } from '~/contract/operations'
import { api, call, reportFailure, reportSuccess } from '~/api'
import { periodListChanged } from '~/composables/usePeriodListRevision'
import { QUERY_KEYS } from '~/queries/keys'
import { apiTimestampOf } from '~/utils/dates'
import { nextGeneration, reconcileWrite } from '~/utils/mutationGuard'

/**
 * One page of the list operation. `sort` is the app pagination syntax (`-startDateTime` for
 * newest first); the use case's whitelist refuses anything else.
 */
export function fetchOnCallPeriodsPage(
  page: number,
  size: number,
  sort?: string
): Promise<OnCallPeriodList> {
  return call(() => api().onCallPeriods.list({ page, size, sort }))
}

/** One period with its holidays, for the detail and edit screens. */
export const onCallPeriodQuery = (periodId: number) =>
  defineQueryOptions({
    key: QUERY_KEYS.onCallPeriods.byId(periodId),
    query: () => call(() => api().onCallPeriods.get({ id: periodId }))
  })

/** `'YYYY-MM-DDTHH:MM'` at the store's precision, as the operation's schema requires. */
export type CreateOnCallPeriodVars = OperationInput<'onCallPeriods:create'>

export const useCreateOnCallPeriod = defineMutation(() => {
  return useMutation({
    mutation: (vars: CreateOnCallPeriodVars) =>
      call(() => api().onCallPeriods.create(vars)),
    onSuccess: () => reportSuccess('On-call period created'),
    onError: (error: unknown) => reportFailure(error, 'Failed to create period')
  })
})

export type UpdateOnCallPeriodVars = OperationInput<'onCallPeriods:update'>

export const useUpdateOnCallPeriod = defineMutation(() => {
  const queryCache = useQueryCache()

  return useMutation({
    onMutate: (vars: UpdateOnCallPeriodVars) => {
      const key = QUERY_KEYS.onCallPeriods.byId(vars.id)

      // A read already on its way could answer after this edit and overwrite it; stop it first, so
      // the snapshot below is the value this write is responsible for restoring.
      queryCache.cancelQueries({ key, exact: true })

      const previous = queryCache.getQueryData<OnCallPeriod>(key)

      if (previous) {
        // The range is what this write changes. The holidays are the replace's business, so the
        // optimistic value keeps the set the cache already holds.
        queryCache.setQueryData(key, {
          ...previous,
          startDateTime: apiTimestampOf(vars.startDateTime),
          endDateTime: apiTimestampOf(vars.endDateTime)
        })
      }

      return { previous: previous ?? null, generation: nextGeneration(key) }
    },
    mutation: (vars: UpdateOnCallPeriodVars) =>
      call(() =>
        api().onCallPeriods.update({
          id: vars.id,
          startDateTime: vars.startDateTime,
          endDateTime: vars.endDateTime
        })
      ),
    onError: (error: unknown, vars: UpdateOnCallPeriodVars, context) => {
      reconcileWrite(queryCache, QUERY_KEYS.onCallPeriods.byId(vars.id), context.generation, {
        previous: context.previous
      })
      reportFailure(error, 'Failed to update period')
    },
    onSuccess: (updated: OnCallPeriod, vars: UpdateOnCallPeriodVars, context) => {
      reconcileWrite(queryCache, QUERY_KEYS.onCallPeriods.byId(vars.id), context.generation, {
        confirmed: updated
      })
      // The ledger's accumulated pages still hold the old range; a later holiday refusal must not
      // undo this signal, so it is sent by the write that landed, not by the form that called it.
      periodListChanged()
      reportSuccess('On-call period updated')
    }
  })
})

export const useDeleteOnCallPeriod = defineMutation(() => {
  const queryCache = useQueryCache()

  return useMutation({
    mutation: (id: number) => call(() => api().onCallPeriods.delete({ id })),
    onSuccess: (_data: void, id: number) => {
      reportSuccess('On-call period deleted')

      // The row is gone, and so are its holidays, incidents, earnings and report: the cascade is
      // the store's, so every cached branch that named the id is stale. Nothing is refetched here —
      // a read of the deleted row could only answer "not found" — so the entries are marked stale
      // and the next screen that asks reads afresh.
      for (const key of [
        QUERY_KEYS.onCallPeriods.byId(id),
        QUERY_KEYS.holidays.byPeriod(id),
        QUERY_KEYS.incidents.byPeriod(id),
        QUERY_KEYS.earnings.byPeriod(id),
        QUERY_KEYS.onCallPeriodReport.byPeriod(id)
      ]) {
        void queryCache.invalidateQueries({ key, exact: true }, false)
      }
    },
    onError: (error: unknown) => reportFailure(error, 'Failed to delete period')
  })
})

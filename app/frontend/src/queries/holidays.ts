import { defineMutation, defineQueryOptions, useMutation, useQueryCache } from '@pinia/colada'
import type { Holiday } from '~/contract/on-call-period'
import { api, call, reportFailure, reportSuccess } from '~/api'
import { periodListChanged } from '~/composables/usePeriodListRevision'
import { QUERY_KEYS } from '~/queries/keys'
import { nextGeneration, reconcileWrite } from '~/utils/mutationGuard'

export const holidaysQuery = (periodId: number) =>
  defineQueryOptions({
    key: QUERY_KEYS.holidays.byPeriod(periodId),
    query: () => call(() => api().onCallPeriods.getHolidays({ id: periodId }))
  })

export interface SaveHolidaysVars {
  periodId: number
  holidays: Holiday[]
}

export const useSaveHolidays = defineMutation(() => {
  const queryCache = useQueryCache()

  return useMutation({
    onMutate: (vars: SaveHolidaysVars) => {
      const key = QUERY_KEYS.holidays.byPeriod(vars.periodId)

      // Stop a read that could land after this write and overwrite the optimistic set.
      queryCache.cancelQueries({ key, exact: true })

      const previous = queryCache.getQueryData<Holiday[]>(key)

      queryCache.setQueryData(key, vars.holidays)

      return {
        previous: previous ?? null,
        periodId: vars.periodId,
        generation: nextGeneration(key)
      }
    },
    mutation: (vars: SaveHolidaysVars) =>
      call(() =>
        api().onCallPeriods.replaceHolidays({
          id: vars.periodId,
          // The rows come from `ref`/`reactive` state, so they are Proxies. The preload hands the
          // payload to `ipcRenderer.invoke`, which structured-clones it, and a Proxy cannot be
          // cloned: plain copies are what crosses the boundary.
          holidays: vars.holidays.map((holiday) => ({ date: holiday.date, name: holiday.name }))
        })
      ),
    onError: (error: unknown, _vars: SaveHolidaysVars, context) => {
      reconcileWrite(
        queryCache,
        QUERY_KEYS.holidays.byPeriod(context.periodId ?? _vars.periodId),
        context.generation,
        { previous: context.previous }
      )
      reportFailure(error, 'Failed to save holidays')
    },
    onSuccess: (saved: Holiday[], _vars: SaveHolidaysVars, context) => {
      const periodId = context.periodId ?? _vars.periodId

      reconcileWrite(queryCache, QUERY_KEYS.holidays.byPeriod(periodId), context.generation, {
        confirmed: saved
      })
      // The period's own answer carries its holidays, so the detail screen's cached period is stale
      // the moment the set changes. The invalidate refetches an active entry: without it the detail
      // screen would show the previous set until `staleTime` elapsed.
      void queryCache.invalidateQueries({
        key: QUERY_KEYS.onCallPeriods.byId(periodId),
        exact: true
      })
      // The ledger names each row's holidays; only a landed set makes its pages stale.
      periodListChanged()
      reportSuccess('Holidays saved')
    }
  })
})

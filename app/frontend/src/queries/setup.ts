import { defineMutation, defineQueryOptions, useMutation, useQueryCache } from '@pinia/colada'
import type { SetupStatus } from '~/contract/setup'
import { api, call, reportFailure, reportSuccess } from '~/api'
import { invalidateStoreReads } from '~/queries/invalidate'
import { QUERY_KEYS } from '~/queries/keys'
import { nextGeneration, reconcileWrite } from '~/utils/mutationGuard'

/**
 * The first-run wizard's three operations (#504): the read the shell decides on, the write that records
 * the wizard ran, and the reset that takes the record and the store back to the seed.
 *
 * The read is a query because both writes reconcile it: the record is what closes the wizard, and the
 * reset is what opens it again, without a reload in between.
 */
export const setupStatusQuery = defineQueryOptions({
  key: QUERY_KEYS.setup.root(),
  query: () => call(() => api().setup.status())
})

/**
 * Finishing or skipping the wizard. The answer is the store's new status, and both writes go through
 * `reconcileWrite` like every other write: an answer that settles after a newer one has been sent does
 * not get to put its own status in the cache.
 *
 * No success toast: the wizard going away is the confirmation. A failure is toasted, because there is
 * nowhere on the screen it belongs.
 */
export const useCompleteSetup = defineMutation(() => {
  const queryCache = useQueryCache()
  const key = QUERY_KEYS.setup.root()

  return useMutation({
    mutation: () => call(() => api().setup.complete()),
    onMutate: () => ({
      previous: queryCache.getQueryData<SetupStatus>(key) ?? null,
      generation: nextGeneration(key)
    }),
    onSuccess: (status: SetupStatus, _input: void, context) => {
      reconcileWrite(queryCache, key, context.generation, { confirmed: status })
    },
    onError: (error: unknown, _input: void, context) => {
      reconcileWrite(queryCache, key, context.generation, { previous: context.previous })
      reportFailure(error, 'Setup could not be finished')
    }
  })
})

/**
 * Back to the first run: the store is emptied to its seed and the record is cleared in one write, so
 * every cached read is stale and the wizard is due again as soon as the status agrees.
 */
export const useResetSetup = defineMutation(() => {
  const queryCache = useQueryCache()
  const key = QUERY_KEYS.setup.root()

  return useMutation({
    mutation: () => call(() => api().setup.reset()),
    onMutate: () => ({
      previous: queryCache.getQueryData<SetupStatus>(key) ?? null,
      generation: nextGeneration(key)
    }),
    onSuccess: (status: SetupStatus, _input: void, context) => {
      reconcileWrite(queryCache, key, context.generation, { confirmed: status })
      invalidateStoreReads(queryCache)
      reportSuccess('The app was reset')
    },
    onError: (error: unknown, _input: void, context) => {
      reconcileWrite(queryCache, key, context.generation, { previous: context.previous })
      reportFailure(error, 'The app could not be reset')
    }
  })
})

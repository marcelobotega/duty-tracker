import { defineMutation, defineQueryOptions, useMutation, useQueryCache } from '@pinia/colada'
import type { UpdateCheckResult } from '../../../contract/update'
import { api, call, reportFailure } from '~/api'
import { QUERY_KEYS } from '~/queries/keys'

/**
 * The updater's reads and writes (#612). `update:status` is a query, so mounting Settings → Data
 * names the running version and any staged build without reaching the network; the restart is the
 * #507 mutation below.
 *
 * There is no success toast: a staged build is announced by the pane and the floating notice at
 * the window's top right, and the restart quits before a toast could be read.
 */
export const updateStatusQuery = defineQueryOptions({
  key: QUERY_KEYS.update.status(),
  query: () => call(() => api().update.status())
})

/**
 * The pane's `Check for updates`: a quiet check, answered with the outcome it prints inline. A
 * landed check invalidates the status, because a staged build is what the pane's `1.4.0 is ready`
 * line reads.
 */
export const useCheckForUpdates = defineMutation(() => {
  const queryCache = useQueryCache()

  return useMutation({
    mutation: () => call(() => api().update.check()),
    onSuccess: (result: UpdateCheckResult) => {
      if (result.kind !== 'failed') {
        void queryCache.invalidateQueries({ key: QUERY_KEYS.update.root() })
      }
    },
    onError: (error: unknown) => reportFailure(error, 'Could not check for updates')
  })
})

/**
 * The self-updater's one write (#507), as a mutation so a refusal is reported the way every other
 * write's is. There is no success toast: the main process quits and relaunches the new bundle, so the
 * window that would show it is gone.
 */
export const useRestartForUpdate = defineMutation(() => {
  return useMutation({
    mutation: () => call(() => api().update.restart()),
    onError: (error: unknown) => reportFailure(error, 'Could not restart to update')
  })
})

/**
 * Dismissing the notice is recorded in main, so a window created later this launch does not
 * replay it. It is cosmetic either way — the staged bundle and the install on quit are main's —
 * and the local hide stands whatever the answer; a refusal is still reported like every write's.
 */
export const useDismissForUpdate = defineMutation(() => {
  return useMutation({
    mutation: () => call(() => api().update.dismiss()),
    onError: (error: unknown) => reportFailure(error, 'Could not dismiss the update notice')
  })
})

/**
 * The pane's automatic-updates switch. The answer is the status read it lands on, so the pane
 * invalidates rather than trusting its own echo; a refusal is reported like every other write's.
 */
export const useSetEnabledForUpdate = defineMutation(() => {
  const queryCache = useQueryCache()

  return useMutation({
    mutation: (enabled: boolean) => call(() => api().update.setEnabled({ enabled })),
    onSuccess: () => {
      void queryCache.invalidateQueries({ key: QUERY_KEYS.update.root() })
    },
    onError: (error: unknown) => reportFailure(error, 'Could not change automatic updates')
  })
})

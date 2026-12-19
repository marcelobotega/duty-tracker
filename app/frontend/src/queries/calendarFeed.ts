import { defineMutation, defineQueryOptions, useMutation, useQueryCache } from '@pinia/colada'
import { api, call, reportFailure, reportSuccess } from '~/api'
import { periodListChanged } from '~/composables/usePeriodListRevision'
import { QUERY_KEYS } from '~/queries/keys'

export const calendarFeedPreviewQuery = defineQueryOptions({
  key: QUERY_KEYS.calendarFeed.preview(),
  query: () => call(() => api().calendarFeed.preview())
})

export const calendarFeedLastRunQuery = defineQueryOptions({
  key: QUERY_KEYS.calendarFeed.lastRun(),
  query: () => call(() => api().calendarFeed.lastRun())
})

export const useSyncCalendarFeed = defineMutation(() => {
  const queryCache = useQueryCache()

  return useMutation({
    mutation: () => call(() => api().calendarFeed.sync()),
    onSuccess: ({ imported, skipped }) => {
      void queryCache.invalidateQueries({ key: QUERY_KEYS.onCallPeriods.root() })
      periodListChanged()

      if (imported > 0) {
        const noun = imported === 1 ? 'period' : 'periods'
        const skippedLabel = skipped > 0 ? ` · ${skipped} skipped` : ''

        reportSuccess(`Imported ${imported} on-call ${noun} from incident.io${skippedLabel}`)
      }
    },
    onError: (error: unknown) => reportFailure(error, 'Failed to sync the calendar feed'),
    onSettled: () => {
      void queryCache.invalidateQueries({ key: QUERY_KEYS.calendarFeed.lastRun() })
    }
  })
})

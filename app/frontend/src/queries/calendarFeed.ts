import { defineQueryOptions } from '@pinia/colada'
import { api, call } from '~/api'
import { QUERY_KEYS } from '~/queries/keys'

export const calendarFeedPreviewQuery = defineQueryOptions({
  key: QUERY_KEYS.calendarFeed.preview(),
  query: () => call(() => api().calendarFeed.preview())
})

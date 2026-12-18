import { defineQueryOptions } from '@pinia/colada'
import { api, call } from '~/api'
import { QUERY_KEYS } from '~/queries/keys'

export const earningsQuery = (periodId: number) =>
  defineQueryOptions({
    key: QUERY_KEYS.earnings.byPeriod(periodId),
    query: () => call(() => api().onCallPeriods.getEarnings({ id: periodId }))
  })

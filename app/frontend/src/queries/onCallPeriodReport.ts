import { defineQueryOptions } from '@pinia/colada'
import { api, call } from '~/api'
import { QUERY_KEYS } from '~/queries/keys'

export const onCallPeriodReportQuery = (periodId: number) =>
  defineQueryOptions({
    key: QUERY_KEYS.onCallPeriodReport.byPeriod(periodId),
    query: () => call(() => api().onCallPeriods.getReport({ id: periodId }))
  })

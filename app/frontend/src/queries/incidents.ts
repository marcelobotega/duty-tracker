import {
  defineMutation,
  defineQueryOptions,
  useMutation,
  useQueryCache,
  type QueryCache
} from '@pinia/colada'
import type {
  Incident,
  IncidentEdit,
  IncidentList,
  IncidentLogInput
} from '~/contract/incident'
import { api, call, reportFailure, reportSuccess } from '~/api'
import { QUERY_KEYS } from '~/queries/keys'

export function fetchIncidentsPage(
  onCallPeriodId: number,
  page: number,
  size: number
): Promise<IncidentList> {
  return call(() => api().incidents.list({ onCallPeriodId, page, size }))
}

/** One incident, for a screen that shows an incident it did not read from a page. */
export function fetchIncident(id: number): Promise<Incident> {
  return call(() => api().incidents.get({ id }))
}

/**
 * One incident's calculated overtime (`POST …/incidents/{id}/calculate`). The period detail asks per
 * row, so the segments a row shows are the operation's own answer and every screen that reads the
 * same incident shares one cached entry.
 */
export const incidentOvertimeQuery = (incidentId: number) =>
  defineQueryOptions({
    key: QUERY_KEYS.incidents.overtime(incidentId),
    query: () => call(() => api().incidents.calculate({ id: incidentId }))
  })

/**
 * What `incidents:update` accepts without the id: the payload an incident form sends, and the one
 * `useIncidents` completes with the row it edits.
 */
export type IncidentChange = Omit<IncidentEdit, 'id'>

export const useCreateIncident = defineMutation(() => {
  const queryCache = useQueryCache()

  return useMutation({
    mutation: (request: IncidentLogInput) => call(() => api().incidents.log(request)),
    onSuccess: () => {
      reportSuccess('Incident logged')
      markIncidentsStale(queryCache)
    },
    onError: (error: unknown) => reportFailure(error, 'Failed to log incident')
  })
})

export interface UpdateIncidentVars {
  request: IncidentEdit
}

export const useUpdateIncident = defineMutation(() => {
  const queryCache = useQueryCache()

  return useMutation({
    mutation: (vars: UpdateIncidentVars) => call(() => api().incidents.update(vars.request)),
    onSuccess: () => {
      reportSuccess('Incident updated')
      markIncidentsStale(queryCache)
    },
    onError: (error: unknown) => reportFailure(error, 'Failed to update incident')
  })
})

export interface DeleteIncidentVars {
  id: number
}

export const useDeleteIncident = defineMutation(() => {
  const queryCache = useQueryCache()

  return useMutation({
    mutation: (vars: DeleteIncidentVars) => call(() => api().incidents.delete({ id: vars.id })),
    onSuccess: () => {
      reportSuccess('Incident deleted')
      markIncidentsStale(queryCache)
    },
    onError: (error: unknown) => reportFailure(error, 'Failed to delete incident')
  })
})

/**
 * Marks every cached incident answer stale after a write. The list is `useInfiniteList`'s own state
 * and resets itself; the per-incident overtime the period detail shows is a descendant of this key,
 * so an edited or deleted incident's summary is refetched because its screen still asks for it.
 */
function markIncidentsStale(queryCache: QueryCache): void {
  void queryCache.invalidateQueries({ key: QUERY_KEYS.incidents.root() })
}

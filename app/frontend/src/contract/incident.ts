import type {
  IncidentResponse,
  IncidentLogRequest,
  IncidentUpdate
} from '../../bindings/github.com/marcelorodrigo/duty-tracker/app/internal/contract/index.js'

export type {
  IncidentList,
  IncidentListQuery
} from '../../bindings/github.com/marcelorodrigo/duty-tracker/app/internal/contract/index.js'

/** An incident as the operations answer it. */
export type Incident = IncidentResponse

/** Input accepted by `incidents:log`. */
export type IncidentLogInput = IncidentLogRequest

/** Input accepted by `incidents:update`, including the id. */
export type IncidentEdit = IncidentUpdate

import type { Incident, IncidentList } from '../../contract/incident'
import type { Clock } from '../domain/clock'
import { formatApiTimestamp } from '../domain/api-timestamp'
import {
  IncidentNotFoundError,
  IncidentOverlapError,
  InvalidIncidentError
} from '../domain/errors'
import {
  requirePositiveIncidentId,
  validateIncidentFields,
  validateIncidentWindow,
  type PeriodWindow
} from '../domain/incident'
import { formatLocalDateTime, parseLocalDateTime } from '../domain/local-date-time'
import { readPage, toPageRequest, type PageQuery, type Pager, type SortOrder } from './pagination'

/**
 * The incident operations (#493), one module for the CRUD resource: the checks in their order,
 * the period-window parse and the row mapping sit together. The overtime calculation stays in
 * `incident/calculate.ts` — it is the period-calculation cluster, a separate concern.
 *
 * The payloads are declared here, one per operation; the boundary already parsed and checked
 * their formats, so every value is the store's text (`'YYYY-MM-DDTHH:MM'`), never a Date.
 */
export interface IncidentId {
  readonly id: number
}

/** `LogIncidentRequest`: the period the incident belongs to is part of the payload. */
export interface NewIncident {
  readonly onCallPeriodId: number
  readonly name: string
  readonly startDateTime: string
  readonly endDateTime: string
}

/** `IncidentUpdate` plus the id; the period is not editable. */
export interface IncidentUpdate {
  readonly id: number
  readonly name: string
  readonly startDateTime: string
  readonly endDateTime: string
}

/** `ListIncidentsRequest`: the page, plus the optional period the list is narrowed to. */
export interface IncidentListQuery extends PageQuery {
  readonly onCallPeriodId?: number | null
}

/**
 * The row these use cases read, in the strings the store keeps. Declared here rather than imported
 * from the store, so the use-case layer cannot reach the database (the #473 dependency rules);
 * `store.incidents` satisfies it structurally.
 */
export interface IncidentRow {
  readonly id: number
  readonly onCallPeriodId: number
  readonly name: string
  /** `'YYYY-MM-DDTHH:MM'`, the store's minute form. */
  readonly startDateTime: string
  readonly endDateTime: string
  readonly createdAt: string
}

/**
 * `IncidentResponse`, field for field. The timestamps go through `formatApiTimestamp`, because the
 * API wrote seconds that the store does not keep — and a golden fixture compares the text.
 */
export function toIncidentResponse(incident: IncidentRow): Incident {
  return {
    id: incident.id,
    onCallPeriodId: incident.onCallPeriodId,
    name: incident.name,
    startDateTime: formatApiTimestamp(incident.startDateTime),
    endDateTime: formatApiTimestamp(incident.endDateTime),
    createdAt: formatApiTimestamp(incident.createdAt)
  }
}

/**
 * The period an incident is logged against or updated in, as the store answers it: the wall-clock
 * text of its range, not a parsed value. The use case parses, so no repository ever has to know what
 * date-time values are. `store.periods` satisfies this shape.
 */
export interface IncidentPeriodFinder {
  findById(id: number): StoredPeriodWindow | undefined
}

export interface StoredPeriodWindow {
  readonly startDateTime: string
  readonly endDateTime: string
}

/** The stored range, as the wall-clock values the domain's two comparisons take. */
export function toPeriodWindow(period: StoredPeriodWindow): PeriodWindow {
  return {
    startDateTime: parseLocalDateTime(period.startDateTime),
    endDateTime: parseLocalDateTime(period.endDateTime)
  }
}

export interface IncidentLogger {
  create(values: {
    readonly onCallPeriodId: number
    readonly name: string
    readonly startDateTime: string
    readonly endDateTime: string
    readonly createdAt: string
  }): IncidentRow

  existsOverlapping(
    onCallPeriodId: number,
    start: string,
    end: string,
    excludeId: number | null
  ): boolean
}

export interface IncidentUpdater {
  findById(id: number): IncidentRow | undefined

  update(
    id: number,
    values: { readonly name: string; readonly startDateTime: string; readonly endDateTime: string }
  ): boolean

  existsOverlapping(
    onCallPeriodId: number,
    start: string,
    end: string,
    excludeId: number | null
  ): boolean
}

export interface IncidentFinder {
  findById(id: number): IncidentRow | undefined
}

export interface IncidentDeleter {
  findById(id: number): IncidentRow | undefined
  deleteById(id: number): boolean
}

/** One page of rows, narrowed to a period when the query named one. */
export interface IncidentPageReader {
  findPage(page: {
    readonly limit: number
    readonly offset: number
    readonly sorts: readonly SortOrder[]
    readonly onCallPeriodId: number | null
  }): IncidentRow[]

  count(onCallPeriodId: number | null): number
}

/** Everything the incident operations need; `store.incidents` satisfies it. */
export interface IncidentRepository
  extends IncidentLogger, IncidentUpdater, IncidentDeleter, IncidentPageReader {}

/**
 * `logIncident` (#493) checks, in order: the period id, the
 * incident's own values, the period lookup, the window inside it, then the overlap question.
 *
 * The order is what a refusal answers with. A blank name on a missing period is `name is required`,
 * not "Period not found", and a window outside its period is refused before any overlap query runs.
 * A missing period is an `INVALID_INCIDENT` refusal, not the missing-period refusal used by the
 * period's own operations.
 *
 * `createdAt` is the business clock's, read once so the value the validator compared and the value
 * the row keeps are the same minute.
 */
export function logIncident(periods: IncidentPeriodFinder, incidents: IncidentLogger, clock: Clock) {
  return (input: NewIncident): Incident => {
    if (!Number.isInteger(input.onCallPeriodId) || input.onCallPeriodId <= 0) {
      throw new InvalidIncidentError('onCallPeriodId must be a positive number')
    }

    const now = clock.now()
    const start = parseLocalDateTime(input.startDateTime)
    const end = parseLocalDateTime(input.endDateTime)

    validateIncidentFields({ name: input.name, startDateTime: start, endDateTime: end }, now)

    const period = periods.findById(input.onCallPeriodId)

    if (period === undefined) {
      throw new InvalidIncidentError('Period not found')
    }

    validateIncidentWindow(start, end, toPeriodWindow(period))

    if (
      incidents.existsOverlapping(input.onCallPeriodId, input.startDateTime, input.endDateTime, null)
    ) {
      throw new IncidentOverlapError()
    }

    const created = incidents.create({
      onCallPeriodId: input.onCallPeriodId,
      name: input.name,
      startDateTime: formatLocalDateTime(start),
      endDateTime: formatLocalDateTime(end),
      createdAt: formatLocalDateTime(now)
    })

    return toIncidentResponse(created)
  }
}

/**
 * The sortable-field whitelist. A field
 * that is not here is refused by `pagination.ts`, never silently dropped.
 */
export const SORTABLE_FIELDS = [
  'id',
  'onCallPeriodId',
  'name',
  'startDateTime',
  'endDateTime',
  'createdAt'
] as const

/**
 * The default order is the earliest incident first. Note what is *not* here — the
 * period list applies `withIdTieBreaker`, while the incident list does not,
 * so two incidents starting in the same minute are ordered however the store answers. Adding the
 * tie-breaker would change the current list ordering.
 */
export const DEFAULT_SORT: readonly SortOrder[] = [{ field: 'startDateTime', direction: 'ASC' }]

/**
 * `listIncidents` (#493) and its `onCallPeriodId` filter.
 *
 * The filter is part of the page, not a second query: the count has to describe the same set the
 * rows came from, or `totalPages` would describe the whole table. `null` is the filter's absence,
 * which is how the query arrives when the window lists every incident.
 */
export function listIncidents(incidents: IncidentPageReader) {
  return (input: IncidentListQuery): IncidentList => {
    const onCallPeriodId = input.onCallPeriodId ?? null
    const request = toPageRequest(input, {
      sortableFields: SORTABLE_FIELDS,
      defaultSort: DEFAULT_SORT
    })
    const pager: Pager<IncidentRow> = {
      findPage: (page) => incidents.findPage({ ...page, onCallPeriodId }),
      count: () => incidents.count(onCallPeriodId)
    }
    const { rows, ...page } = readPage(pager, request)

    return { content: rows.map(toIncidentResponse), ...page }
  }
}

/**
 * `getIncident` (#493) requires a positive id before the row is
 * looked for, so an id of `0` is a 400 naming the rule rather than a 404 saying it is missing.
 */
export function getIncident(incidents: IncidentFinder) {
  return (input: IncidentId): Incident => {
    requirePositiveIncidentId(input.id)

    const incident = incidents.findById(input.id)

    if (incident === undefined) {
      throw new IncidentNotFoundError(input.id)
    }

    return toIncidentResponse(incident)
  }
}

/**
 * `updateIncident` (#493) checks, in order: the id, the row it names, the
 * values, the period that row belongs to, the window inside it, then the overlap question with the
 * row itself excluded.
 *
 * That exclusion is what lets an update keep its own range while changing the name. It also means
 * the period is read from the *stored* row, not from the payload: an incident cannot move between
 * periods through an update, as the operation has no field for it.
 */
export function updateIncident(
  incidents: IncidentUpdater,
  periods: IncidentPeriodFinder,
  clock: Clock
) {
  return (input: IncidentUpdate): Incident => {
    requirePositiveIncidentId(input.id)

    const existing = incidents.findById(input.id)

    if (existing === undefined) {
      throw new IncidentNotFoundError(input.id)
    }

    const start = parseLocalDateTime(input.startDateTime)
    const end = parseLocalDateTime(input.endDateTime)

    validateIncidentFields(
      { name: input.name, startDateTime: start, endDateTime: end },
      clock.now()
    )

    const period = periods.findById(existing.onCallPeriodId)

    if (period === undefined) {
      throw new InvalidIncidentError('On-call period not found')
    }

    validateIncidentWindow(start, end, toPeriodWindow(period))

    if (
      incidents.existsOverlapping(
        existing.onCallPeriodId,
        input.startDateTime,
        input.endDateTime,
        existing.id
      )
    ) {
      throw new IncidentOverlapError()
    }

    incidents.update(existing.id, {
      name: input.name,
      // A stored row can keep a sub-minute part (`2025-12-02T02:00:37.527185`). A window the
      // caller did not move must not be rewritten, or an edit that never touched it would erase it
      // (as the period form guards, #500).
      startDateTime: keepsStoredText(existing.startDateTime, input.startDateTime)
        ? existing.startDateTime
        : formatLocalDateTime(start),
      endDateTime: keepsStoredText(existing.endDateTime, input.endDateTime)
        ? existing.endDateTime
        : formatLocalDateTime(end)
    })

    const saved = incidents.findById(existing.id)

    if (saved === undefined) {
      throw new Error(`incident ${existing.id} is missing right after it was updated`)
    }

    return toIncidentResponse(saved)
  }
}

/**
 * Whether the requested minute is the minute the stored text falls on, so the stored text can stand.
 * The window states whole minutes (`wallClockTimestamp`), so the first sixteen characters are the
 * minute the caller saw; the seconds and fraction a stored row can carry are not part of it.
 */
function keepsStoredText(stored: string, requested: string): boolean {
  return stored.slice(0, 16) === requested.slice(0, 16)
}

/**
 * Deletes an incident (#493). The id is checked first, then the row is looked up, so deleting an
 * incident that is not there answers `INCIDENT_MISSING` rather than the quiet 204 a repeated period
 * delete gets (#491). `INCIDENT_MISSING` is what the screen shows, and the operation answers nothing on success.
 */
export function deleteIncident(incidents: IncidentDeleter) {
  return (input: IncidentId): void => {
    requirePositiveIncidentId(input.id)

    if (incidents.findById(input.id) === undefined) {
      throw new IncidentNotFoundError(input.id)
    }

    incidents.deleteById(input.id)
  }
}

/**
 * The incident operations as the handler map reads them. The overtime calculation
 * (`incidents:calculate`) is wired separately in the handlers — see `incident/calculate.ts`.
 */
export function createIncidentHandlers(
  incidents: IncidentRepository,
  periods: IncidentPeriodFinder,
  clock: Clock
) {
  return {
    'incidents:log': logIncident(periods, incidents, clock),
    'incidents:list': listIncidents(incidents),
    'incidents:get': getIncident(incidents),
    'incidents:update': updateIncident(incidents, periods, clock),
    'incidents:delete': deleteIncident(incidents)
  }
}

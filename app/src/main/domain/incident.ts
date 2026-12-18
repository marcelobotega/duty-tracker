import { InvalidIncidentError } from './errors'
import {
  compareLocalDateTimes,
  type LocalDateTime
} from './local-date-time'

/**
 * Validates an incident's fields first, then checks that its range fits inside the period.
 *
 * The order is deliberate: check `name` and "the end comes after the start" **before** it looked
 * the period up, so a request that is wrong twice answers the field rule; that is the message a
 * golden fixture compares. Working hours are deliberately absent: an incident inside them is a
 * valid row, and the overtime calculation (#495) is what refuses it with
 * `INCIDENT_DURING_WORKING_HOURS`. The period's bounds are what bound the window: an incident may
 * sit anywhere inside it, the future included.
 *
 * The overlap question needs the store, so it lives in the use cases, as the period's does (#491).
 */

/** The values of one incident, parsed. The store's text is the use case's concern. */
export interface IncidentWindow {
  readonly name: string
  readonly startDateTime: LocalDateTime
  readonly endDateTime: LocalDateTime
}

/** The range an incident has to sit inside, as its period states it. */
export interface PeriodWindow {
  readonly startDateTime: LocalDateTime
  readonly endDateTime: LocalDateTime
}

/**
 * `LogIncidentValidator`'s field rules, and `UpdateIncidentValidator`'s once it had the existing row.
 *
 * Whitespace-only names are rejected. There is no "future" rule: an incident may sit anywhere
 * inside its period, today or in the future, so only the ordering of the two ends is checked here.
 * An end equal to the start is refused by "at least 1 minute": the boundary's text is whole
 * minutes, so "after the start" and "at least a minute after it" are the same rule here.
 */
export function validateIncidentFields(incident: IncidentWindow): void {
  if (incident.name.trim() === '') {
    throw new InvalidIncidentError('name is required')
  }

  if (compareLocalDateTimes(incident.endDateTime, incident.startDateTime) <= 0) {
    throw new InvalidIncidentError(
      'Incident endDateTime must be at least 1 minute after startDateTime'
    )
  }
}

/**
 * Checks both period bounds inclusively, reporting the start-bound failure first if both ends are
 * outside the period.
 */
export function validateIncidentWindow(
  start: LocalDateTime,
  end: LocalDateTime,
  period: PeriodWindow
): void {
  if (!withinPeriod(start, period)) {
    throw new InvalidIncidentError('Incident startDateTime must be within the on-call period')
  }

  if (!withinPeriod(end, period)) {
    throw new InvalidIncidentError('Incident endDateTime must be within the on-call period')
  }
}

/**
 * The id rule `GetIncidentValidator`, `UpdateIncidentValidator` and `DeleteIncidentValidator` each
 * opened with: an id that cannot name a row is a field refusal, not a lookup that comes back empty —
 * so `0` answers the rule rather than `INCIDENT_MISSING`, as a fixture records.
 */
export function requirePositiveIncidentId(id: number): void {
  if (!Number.isInteger(id) || id <= 0) {
    throw new InvalidIncidentError('Incident id must be a positive number')
  }
}

/** Returns whether a timestamp falls between the period bounds, inclusively. */
function withinPeriod(value: LocalDateTime, period: PeriodWindow): boolean {
  return (
    compareLocalDateTimes(value, period.startDateTime) >= 0 &&
    compareLocalDateTimes(value, period.endDateTime) <= 0
  )
}

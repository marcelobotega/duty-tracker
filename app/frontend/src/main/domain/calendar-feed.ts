import ICAL from 'ical.js'
import { businessWallClockWithSeconds, type Clock } from './clock'
import { CalendarFeedParseError } from './errors'
import { daysInMonth, localDate } from './local-date'
import {
  compareLocalDateTimes,
  localDateTime,
  type LocalDateTime
} from './local-date-time'
import { localTime } from './local-time'

/**
 * Parses an ICS document into the events proposed by the calendar-feed preview.
 *
 * Parsing rules:
 *
 * - **The recurrence window is the caller's.** `ical.js` has no window parameter, so the expansion
 *   is iterated here and stops at the first occurrence at or past `now + 10 years`; anything before
 *   `now - 1 year` is skipped.
 * - **All-day events are dropped.** The preview is a set of wall-clock ranges with a time of day, and
 *   a `VALUE=DATE` event has none.
 * - **Sub-daily recurrence rules are dropped before expansion.** `SECONDLY`, `MINUTELY` and `HOURLY`
 *   would each be millions of occurrences inside the window; the rule is refused, not truncated.
 * - **The result is capped at a thousand occurrences**, taking the head of the feed in the order the
 *   components appear. It is a deterministic cut, not a sample, and the expansion stops once the
 *   cap is reached.
 * - **A `RECURRENCE-ID` override replaces its occurrence** when it shares the master's UID: the
 *   replacement's own start, end and summary are what the preview proposes.
 * - **Times are the business wall clock at second precision.** A floating time is already wall-clock
 *   and is read as written; a UTC or `TZID` time is an instant, converted through Europe/Amsterdam
 *   through Europe/Amsterdam.
 *
 * The window is compared as Amsterdam wall-clock values for both kinds of occurrence.
 */

/** One `VEVENT` occurrence: the summary and the wall-clock range it covers. */
export interface CalendarFeedEvent {
  readonly summary: string
  readonly startDateTime: LocalDateTime
  readonly endDateTime: LocalDateTime
}

/** Maximum number of occurrences returned for one feed. */
export const MAX_PARSED_EVENTS = 1000

/** Recurrence window before the current date. */
export const RECURRENCE_YEARS_BACK = 1

/** Recurrence window after the current date. */
export const RECURRENCE_YEARS_FORWARD = 10

/** Recurrence frequencies too dense to expand safely. */
const HIGH_FREQUENCY_RULES: ReadonlySet<string> = new Set(['SECONDLY', 'MINUTELY', 'HOURLY'])

/** `ICAL.Timezone.localTimezone`'s id: a time with no zone relation at all. */
const FLOATING_TZID = 'floating'

export function parseCalendarFeed(ics: string, clock: Clock): CalendarFeedEvent[] {
  // Keep seconds when computing the recurrence window boundary.
  const now = businessWallClockWithSeconds(clock.nowInstant())
  const windowStart = addWallClockYears(now, -RECURRENCE_YEARS_BACK)
  const windowEnd = addWallClockYears(now, RECURRENCE_YEARS_FORWARD)

  // Parsing and expansion are lazy, so malformed properties and recurrence rules can fail while a
  // component is being read. Convert those failures to the same parse-refusal error.
  try {
    const events: CalendarFeedEvent[] = []

    for (const component of readEvents(ics)) {
      if (events.length === MAX_PARSED_EVENTS) {
        break
      }

      events.push(
        ...occurrencesOf(component, windowStart, windowEnd, MAX_PARSED_EVENTS - events.length)
      )
    }

    return events
  } catch (error) {
    if (error instanceof CalendarFeedParseError) {
      throw error
    }

    throw new CalendarFeedParseError(`Failed to parse calendar feed: ${messageOf(error)}`, error)
  }
}

/**
 * Adds calendar years, clamping the day to the month's last day. A window that starts on 29 February
 * therefore remains in February.
 */
export function addWallClockYears(value: LocalDateTime, years: number): LocalDateTime {
  const year = value.date.year + years

  return localDateTime(
    localDate(year, value.date.month, Math.min(value.date.day, daysInMonth(year, value.date.month))),
    value.time
  )
}

function readEvents(ics: string): ICAL.Component[] {
  return new ICAL.Component(ICAL.parse(ics)).getAllSubcomponents('vevent')
}

/**
 * The occurrences of one `VEVENT` inside the window, at most `remaining` of them. The caller passes
 * what is left of the cap, so a full answer stops a series instead of expanding occurrences it would
 * then slice away; feed order and the window filters are unchanged.
 */
function occurrencesOf(
  component: ICAL.Component,
  windowStart: LocalDateTime,
  windowEnd: LocalDateTime,
  remaining: number
): CalendarFeedEvent[] {
  const event = new ICAL.Event(component, { exceptions: sameSeriesOverrides(component) })
  const dtStart = event.startDate as ICAL.Time | null

  // `vevent.getStartDate().orElse(null)` and its two refusals: no DTSTART, or a DTSTART that is a
  // date. `ical.js` reads `VALUE=DATE` into `isDate`, so it needs no separate parameter check.
  if (dtStart === null || dtStart.isDate || hasHighFrequencyRule(component)) {
    return []
  }

  const summary = event.summary ?? ''
  const occurrences: CalendarFeedEvent[] = []
  const expansion = event.iterator()
  let next = expansion.next()

  // `RecurExpansion.next()` answers `undefined` once the series is exhausted, despite what its
  // generated type says, so the loop tests the value rather than `null`.
  while (next !== undefined && next !== null && occurrences.length < remaining) {
    // The expansion is ordered by the recurrence id, so the window bound is on that id: an override
    // that moved one occurrence far ahead must not end the series for the ones after it.
    if (compareLocalDateTimes(wallClockOf(next), windowEnd) >= 0) {
      break
    }

    const occurrence = event.getOccurrenceDetails(next)
    const startDateTime = wallClockOf(occurrence.startDate)

    if (compareLocalDateTimes(startDateTime, windowStart) >= 0) {
      occurrences.push({
        // A replacement carries the summary it was given; an ordinary occurrence is the master.
        summary: occurrence.item.summary ?? summary,
        startDateTime,
        endDateTime: wallClockOf(occurrence.endDate)
      })
    }

    next = expansion.next()
  }

  return occurrences
}

/**
 * Returns only `RECURRENCE-ID` components with the same UID, so an override from an unrelated series
 * cannot rewrite this event's range.
 */
function sameSeriesOverrides(component: ICAL.Component): ICAL.Component[] {
  const parent = component.parent
  const uid = component.getFirstPropertyValue('uid')

  if (parent === null || uid === null || component.hasProperty('recurrence-id')) {
    return []
  }

  return parent
    .getAllSubcomponents('vevent')
    .filter(
      (candidate) =>
        candidate !== component &&
        candidate.hasProperty('recurrence-id') &&
        candidate.getFirstPropertyValue('uid') === uid
    )
}

/** Checks the RRULE frequency; RDATE values do not determine the rule's frequency. */
function hasHighFrequencyRule(component: ICAL.Component): boolean {
  const rule = component.getFirstPropertyValue('rrule') as ICAL.Recur | null

  return rule !== null && HIGH_FREQUENCY_RULES.has(rule.freq)
}

/**
 * A floating value is its own wall clock; a zoned
 * one is an instant, and only `toJSDate()` may convert it — reading its fields directly would answer
 * the time in the zone it was written in.
 */
function wallClockOf(time: ICAL.Time): LocalDateTime {
  if (time.zone.tzid === FLOATING_TZID) {
    return localDateTime(
      localDate(time.year, time.month, time.day),
      localTime(time.hour, time.minute, time.second)
    )
  }

  return businessWallClockWithSeconds(time.toJSDate())
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

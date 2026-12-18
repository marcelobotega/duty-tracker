import { formatLocalDate, parseLocalDate, compareLocalDates, type LocalDate } from './local-date'
import { compareLocalTimes, formatLocalTime, parseLocalTime, type LocalTime } from './local-time'

/**
 * A local date-time, as the Europe/Amsterdam wall-clock text every timestamp column holds.
 *
 * "Local" is the whole point: this is what the clock on the wall in Amsterdam said, never an
 * instant. Two different instants can share a wall-clock value (the hour Amsterdam repeats at the
 * end of October) and one wall-clock value can be missing entirely (the hour it skips in March), so
 * a value object that converted implicitly would be wrong twice a year. Nothing here converts: the
 * calendar-feed preview (#497) is the one caller that needs an instant, and it converts explicitly
 * through the clock's zone.
 */
export interface LocalDateTime {
  readonly date: LocalDate
  readonly time: LocalTime
}

export function localDateTime(date: LocalDate, time: LocalTime): LocalDateTime {
  return { date, time }
}

/** Parses `'YYYY-MM-DDTHH:MM'`, `'YYYY-MM-DDTHH:MM:SS'`, or `'YYYY-MM-DDTHH:MM:SS.fffffffff'`. */
export function parseLocalDateTime(text: string): LocalDateTime {
  const separator = text.indexOf('T')

  if (separator !== 10) {
    throw new RangeError(`not an ISO local date-time: ${JSON.stringify(text)}`)
  }

  return localDateTime(
    parseLocalDate(text.slice(0, separator)),
    parseLocalTime(text.slice(separator + 1))
  )
}

/**
 * The formatted value has the date followed by the time, omitting seconds when it has none. A
 * stored `'2026-12-01T15:36'` comes back unchanged, and so does an exported
 * `'2026-12-01T15:36:37.527185'`.
 */
export function formatLocalDateTime(value: LocalDateTime): string {
  return `${formatLocalDate(value.date)}T${formatLocalTime(value.time)}`
}

/** Compares the wall-clock date and time values themselves. */
export function compareLocalDateTimes(left: LocalDateTime, right: LocalDateTime): number {
  return compareLocalDates(left.date, right.date) || compareLocalTimes(left.time, right.time)
}

export function isSameLocalDateTime(left: LocalDateTime, right: LocalDateTime): boolean {
  return compareLocalDateTimes(left, right) === 0
}

/** The day a value falls on, which is the first thing every calculation keys on. */
export function dateOf(value: LocalDateTime): LocalDate {
  return value.date
}

export function timeOf(value: LocalDateTime): LocalTime {
  return value.time
}

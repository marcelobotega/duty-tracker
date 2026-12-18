import type { DayOfWeek } from '~/contract/profile'

/**
 * A date value, as the `'YYYY-MM-DD'` text a column holds and nothing else.
 *
 * A local date is a calendar day, not an instant. `addDays` walks the civil calendar with integer
 * arithmetic, so it cannot land on the wrong side of midnight because the machine's time zone moved
 * and it does not care that Europe/Amsterdam has one 23-hour and one 25-hour day a year. These date
 * values behave the same way, which is exactly what the standby-hours calculation relies on:
 * a compensation day is 24 wall-clock hours even when the civil day is not (#488).
 */
export interface LocalDate {
  readonly year: number
  readonly month: number
  readonly day: number
}

/** The `DayOfWeek` order, so a day's index in this array is what `dayOfWeek` computes. */
const WEEKDAYS: readonly DayOfWeek[] = [
  'MONDAY',
  'TUESDAY',
  'WEDNESDAY',
  'THURSDAY',
  'FRIDAY',
  'SATURDAY',
  'SUNDAY'
]

const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const

/** Builds a date, rejecting one the calendar never had: `2026-02-30` throws instead of rolling over. */
export function localDate(year: number, month: number, day: number): LocalDate {
  requireInteger(year, 1, 9999, 'year')
  requireInteger(month, 1, 12, 'month')
  requireInteger(day, 1, daysInMonth(year, month), 'day')

  return { year, month, day }
}

/** Parses the stored form: exactly four year digits, two month and two day digits. */
export function parseLocalDate(text: string): LocalDate {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text)

  if (match === null) {
    throw new RangeError(`not an ISO local date: ${JSON.stringify(text)}`)
  }

  return localDate(Number(match[1]), Number(match[2]), Number(match[3]))
}

/** The stored form, `'YYYY-MM-DD'`. */
export function formatLocalDate(date: LocalDate): string {
  return `${pad(date.year, 4)}-${pad(date.month, 2)}-${pad(date.day, 2)}`
}

/**
 * `addDays`: calendar days, never 24-hour steps. Adding one day to the spring-forward
 * Sunday still gives the next date, and the day it yields is still a whole compensation day.
 */
export function addDays(date: LocalDate, days: number): LocalDate {
  return civilFromDays(daysFromCivil(date) + days)
}

/** Whole calendar days, unaffected by daylight saving. */
export function daysBetween(from: LocalDate, to: LocalDate): number {
  return daysFromCivil(to) - daysFromCivil(from)
}

/** Compares calendar dates, returning a negative, zero or positive number. */
export function compareLocalDates(left: LocalDate, right: LocalDate): number {
  return left.year - right.year || left.month - right.month || left.day - right.day
}

export function isSameLocalDate(left: LocalDate, right: LocalDate): boolean {
  return compareLocalDates(left, right) === 0
}

/** Returns the contract's day name for a date. */
export function dayOfWeek(date: LocalDate): DayOfWeek {
  // 1970-01-01 was a Thursday, which is index 3 when Monday is 0.
  const index = (((daysFromCivil(date) + 3) % 7) + 7) % 7

  return WEEKDAYS[index]!
}

export function daysInMonth(year: number, month: number): number {
  return month === 2 && isLeapYear(year) ? 29 : DAYS_IN_MONTH[month - 1]!
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
}

function pad(value: number, width: number): string {
  return String(value).padStart(width, '0')
}

function requireInteger(value: number, minimum: number, maximum: number, name: string): void {
  if (!Number.isInteger(value) || value < minimum || value > maximum) {
    throw new RangeError(`${name} must be an integer between ${minimum} and ${maximum}: ${value}`)
  }
}

/**
 * Days since 1970-01-01 in the proleptic Gregorian calendar (Howard Hinnant's `days_from_civil`).
 * Integer arithmetic from here on: no `Date`, no UTC, no local-time trap.
 */
function daysFromCivil({ year, month, day }: LocalDate): number {
  const shiftedYear = month <= 2 ? year - 1 : year
  const era = Math.floor(shiftedYear / 400)
  const yearOfEra = shiftedYear - era * 400
  const shiftedMonth = month + (month > 2 ? -3 : 9)
  const dayOfYear = Math.floor((153 * shiftedMonth + 2) / 5) + day - 1
  const dayOfEra =
    yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear

  return era * 146097 + dayOfEra - 719468
}

function civilFromDays(days: number): LocalDate {
  const shifted = days + 719468
  const era = Math.floor(shifted / 146097)
  const dayOfEra = shifted - era * 146097
  const yearOfEra = Math.floor(
    (dayOfEra -
      Math.floor(dayOfEra / 1460) +
      Math.floor(dayOfEra / 36524) -
      Math.floor(dayOfEra / 146096)) /
      365
  )
  const year = yearOfEra + era * 400
  const dayOfYear =
    dayOfEra - (365 * yearOfEra + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100))
  const shiftedMonth = Math.floor((5 * dayOfYear + 2) / 153)
  const day = dayOfYear - Math.floor((153 * shiftedMonth + 2) / 5) + 1
  const month = shiftedMonth + (shiftedMonth < 10 ? 3 : -9)

  return localDate(month <= 2 ? year + 1 : year, month, day)
}

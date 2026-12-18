import { daysBetween } from './local-date'
import { compareLocalDateTimes, type LocalDateTime } from './local-date-time'
import { InvalidOnCallPeriodError } from './errors'

/**
 * The period rules checked before asking the store whether the range is free: the end comes after the
 * start, and the period lasts at
 * least one whole hour. The order matters — a range that ends before it starts fails the first
 * check, so the second never answers with its own message.
 *
 * The overlap question needs the store, so it lives in the use cases (#491).
 */
export function validateOnCallPeriod(start: LocalDateTime, end: LocalDateTime): void {
  if (compareLocalDateTimes(end, start) <= 0) {
    throw new InvalidOnCallPeriodError('endDateTime must be after startDateTime')
  }

  if (hoursBetween(start, end) < 1) {
    throw new InvalidOnCallPeriodError('Period must be at least 1 hour')
  }
}

/**
 * Whole elapsed wall-clock hours, truncated: 3,599 seconds is 0 hours and 3,600 is 1. A period
 * spanning the March clock change is neither an hour short nor the October one an hour long.
 */
export function hoursBetween(start: LocalDateTime, end: LocalDateTime): number {
  const seconds =
    daysBetween(start.date, end.date) * 86_400 + secondsOfDay(end) - secondsOfDay(start)

  return Math.trunc(seconds / 3600)
}

/** Seconds since midnight, ignoring any fractional second. */
function secondsOfDay(value: LocalDateTime): number {
  return value.time.hour * 3600 + value.time.minute * 60 + value.time.second
}

import { localDate, type LocalDate } from './local-date'
import { localDateTime, type LocalDateTime } from './local-date-time'
import { localTime } from './local-time'

/**
 * The one place the app reads the current time.
 *
 * Every local date and time value means a Europe/Amsterdam wall-clock
 * value, so the clock answers in that zone and in nothing else: no use case can be tempted to ask an
 * `Instant` what day it is. The clock abstraction lets a test specify "now", and `eslint.config.mjs`
 * fails the build on a `new Date()`
 * anywhere else in `src/`.
 */
export interface Clock {
  /** The absolute instant, for the one caller that needs absolute time (#497). */
  nowInstant(): Date

  /**
   * The current wall-clock time at the precision the store keeps: `'YYYY-MM-DDTHH:MM'`. Sub-minute
   * parts are dropped deliberately; a stored timestamp is a minute, as `001-schema.sql` says.
   */
  now(): LocalDateTime

  /** The current calendar date in the business time zone. */
  today(): LocalDate
}

/** The business time zone, fixed: this is not a setting, it is what the compensation rules mean. */
export const BUSINESS_ZONE = 'Europe/Amsterdam'

const WALL_CLOCK = new Intl.DateTimeFormat('en-GB', {
  timeZone: BUSINESS_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23'
})

/** The clock production uses. The only reader of the machine's time zone-independent instant. */
export function systemClock(): Clock {
  return {
    nowInstant: () => new Date(),
    now: () => businessWallClock(new Date()),
    today: () => businessWallClock(new Date()).date
  }
}

/**
 * A clock frozen at `at` (an ISO instant or a `Date`), for tests and for the golden fixtures. A
 * string is read as an instant (`'2026-03-29T01:30:00Z'`), not as a wall-clock value; `now()` then
 * answers what Amsterdam's clock said at that instant.
 */
export function fixedClock(at: Date | string): Clock {
  const instant = new Date(typeof at === 'string' ? at : at.getTime())

  if (Number.isNaN(instant.getTime())) {
    throw new RangeError(`not a valid instant: ${String(at)}`)
  }

  return {
    nowInstant: () => new Date(instant),
    now: () => businessWallClock(instant),
    today: () => businessWallClock(instant).date
  }
}

/**
 * The wall-clock value of an instant in `BUSINESS_ZONE`, to the minute. `Intl` is the only correct
 * way to ask: it carries the zone's full rule history, which a fixed offset would not, and it puts
 * the repeated October hour and the missing March hour on the same footing as `ZonedDateTime`.
 */
export function businessWallClock(instant: Date): LocalDateTime {
  const parts = wallClockParts(instant)

  return localDateTime(
    localDate(parts.year, parts.month, parts.day),
    localTime(parts.hour, parts.minute)
  )
}

/**
 * The same wall clock at the precision a calendar occurrence carries (#497): the seconds survive, and
 * the sub-second part does not exist to begin with. The store keeps minutes, so this is the one
 * caller that asks for more than `businessWallClock`.
 */
export function businessWallClockWithSeconds(instant: Date): LocalDateTime {
  const parts = wallClockParts(instant)

  return localDateTime(
    localDate(parts.year, parts.month, parts.day),
    localTime(parts.hour, parts.minute, parts.second)
  )
}

/** One read of the zone's answer, so the two precisions cannot disagree about the date or the hour. */
function wallClockParts(instant: Date): {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  second: number
} {
  const parts = WALL_CLOCK.formatToParts(instant)
  const read = (type: Intl.DateTimeFormatPartTypes): number =>
    Number(parts.find((part) => part.type === type)?.value)

  return {
    year: read('year'),
    month: read('month'),
    day: read('day'),
    hour: read('hour'),
    minute: read('minute'),
    second: read('second')
  }
}

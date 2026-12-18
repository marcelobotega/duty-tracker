import type Decimal from 'decimal.js'
import type { StandbyRateType } from '~/contract/earnings'
import type { DayOfWeek } from '~/contract/profile'
import {
  addDays,
  compareLocalDates,
  dayOfWeek,
  formatLocalDate,
  isSameLocalDate,
  type LocalDate
} from './local-date'
import type { LocalDateTime } from './local-date-time'
import { hoursAsDouble, type LocalTime } from './local-time'
import { fromDouble, roundHours } from './money'

/**
 * The standby-hours calculation. It preserves the raw floating-point result until rounding to four
 * decimal places.
 *
 * The rules it implements (`doc/on-call-compensation.md`): a full interior day is 24 hours; a period
 * that starts on a day covers what is left of it (the hours outside the work window on a working
 * day, the whole rest of the day otherwise); a period that ends on a day covers what came before it;
 * and a period inside one day is simply the elapsed hours. The 15-hour cap on working days is
 * `standbyDayEntries` below applies the cap before rounding.
 *
 * Time is wall-clock throughout: a day here is 24 hours of the Amsterdam clock, including the March
 * day that lasts 23 real hours and the October day that lasts 25. That is not a bug to be fixed
 * later: compensation uses wall-clock days, and the golden fixtures assert this behavior.
 */

/** The hours the profile counts as work; standby outside them is claimable. */
export interface WorkWindow {
  readonly start: LocalTime
  readonly end: LocalTime
}

export interface StandbyPeriod {
  readonly start: LocalDateTime
  readonly end: LocalDateTime
}

/**
 * The raw hours for one day of a period. `workingDay` is already
 * resolved: the date is one of the profile's working days *and* not a stored holiday.
 */
export function rawStandbyHours(
  period: StandbyPeriod,
  day: LocalDate,
  workingDay: boolean,
  window: WorkWindow
): number {
  const { start, end } = period
  const isStart = isSameLocalDate(day, start.date)
  const isEnd = isSameLocalDate(day, end.date)

  if (isStart && isEnd) {
    const startMinutes = start.time.hour * 60 + start.time.minute
    const endMinutes = end.time.hour * 60 + end.time.minute

    return (endMinutes - startMinutes) / 60.0
  }

  if (isStart) {
    if (!workingDay) {
      return 24.0 - start.time.hour - start.time.minute / 60.0
    }

    const workStart = hoursAsDouble(window.start)
    const workEnd = hoursAsDouble(window.end)
    const onCallStart = start.time.hour + start.time.minute / 60.0
    const preWork = Math.max(0.0, workStart - onCallStart)
    const postWork = Math.max(0.0, 24.0 - Math.max(onCallStart, workEnd))

    return preWork + postWork
  }

  if (isEnd) {
    if (!workingDay) {
      return end.time.hour + end.time.minute / 60.0
    }

    const workStart = hoursAsDouble(window.start)
    const workEnd = hoursAsDouble(window.end)
    const onCallEnd = end.time.hour + end.time.minute / 60.0
    const preWork = Math.min(onCallEnd, workStart)
    const postWork = Math.max(0.0, onCallEnd - workEnd)

    return preWork + postWork
  }

  return 24.0
}

/**
 * Rounds the raw hours to four decimal places, producing values such as `'7.0000'` and `'14.8333'`.
 * Call it with the raw hours after the cap.
 */
export function standbyHours(rawHours: number): Decimal {
  return roundHours(fromDouble(rawHours))
}

/** Maximum claimable hours for a working day in the middle of a period. */
const WORKING_DAY_CAP = 15.0

/** One date's standby entry in a period. */
export interface StandbyDayEntry {
  readonly date: LocalDate
  readonly dayLabel: string
  readonly hours: Decimal
  readonly rateType: StandbyRateType
  readonly capped: boolean
}

/**
 * `standbyDayEntries` (#494): every date the period covers, its label, the
 * rate type and the hours, capped at 15 on a working day in the middle of the period.
 *
 * Three rules are easy to miss:
 *
 * - a stored holiday is not a working day, so it is 24 uncapped hours at the Sunday/Holiday rate
 *   even when the date is a Monday the profile works;
 * - the cap needs *all three* of working day, not a boundary day, and more than 15 raw hours, so the
 *   partial first and last days of a handover week keep their 7 and 9 hours;
 * - Sunday is always the Sunday/Holiday rate, but a Sunday the profile works is still capped when it
 *   sits in the middle of a period — the disagreement `fixtures/golden/README.md` records between
 *   `doc/` and the build.
 */
export function standbyDayEntries(
  period: StandbyPeriod,
  workingDays: readonly DayOfWeek[],
  holidayDates: ReadonlySet<string>,
  window: WorkWindow
): StandbyDayEntry[] {
  const entries: StandbyDayEntry[] = []
  let day = period.start.date

  while (compareLocalDates(day, period.end.date) <= 0) {
    const weekday = dayOfWeek(day)
    const holiday = holidayDates.has(formatLocalDate(day))
    const workingDay = workingDays.includes(weekday) && !holiday
    const partialDay =
      isSameLocalDate(day, period.start.date) || isSameLocalDate(day, period.end.date)
    const rawHours = rawStandbyHours(period, day, workingDay, window)
    const capped = workingDay && !partialDay && rawHours > WORKING_DAY_CAP

    entries.push({
      date: day,
      dayLabel: holiday ? 'Holiday' : dayName(weekday),
      hours: standbyHours(capped ? WORKING_DAY_CAP : rawHours),
      rateType: holiday || weekday === 'SUNDAY' ? 'SUNDAY_HOLIDAY' : 'WEEKDAY_SATURDAY',
      capped
    })
    day = addDays(day, 1)
  }

  return entries
}

/** `DayOfWeek.getDisplayName(TextStyle.FULL, Locale.ENGLISH)`: `'MONDAY'` becomes `'Monday'`. */
function dayName(day: DayOfWeek): string {
  return day.charAt(0) + day.slice(1).toLowerCase()
}

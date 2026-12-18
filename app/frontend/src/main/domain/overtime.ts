import Decimal from 'decimal.js'
import type { OvertimeDayType } from '~/contract/compensation-rate'
import type { DayOfWeek } from '~/contract/profile'
import { IncidentDuringWorkingHoursError } from './errors'
import { addDays, dayOfWeek, formatLocalDate, type LocalDate } from './local-date'
import type { LocalDateTime } from './local-date-time'
import { localTime, minutesOfDay, parseLocalTime, type LocalTime } from './local-time'
import { fromStoredDecimal } from './money'
import { claimableOvertimeHours } from './overtime-hours'

/**
 * Splits incident ranges into overtime segments and applies the matching allowance rates (#495).
 *
 * An incident is first cut into the parts outside the profile's work window — the whole incident on a
 * non-working day — and then each part is cut again at the allowance slots and at midnight. Every
 * sub-segment claims at least one hour, rounded up on its own, which is why a 10-minute block either
 * side of the hour is two hours while rounding the incident once would be one (`overtime-rounds-
 * each-rate-row-up`). The rate follows the day the incident *started*, not the day a midnight split
 * lands on: a Saturday 23:00–01:00 incident keeps Saturday's 50% after midnight, not Sunday's 100%.
 *
 * The allowance gaps stay base-only. A slot at 0% — weekday 06:00–18:00 — covers the segment but
 * emits no allowance line, and an uncovered minute is a gap with no rate at all; either way the base
 * line is there.
 */

/** The minutes in one wall-clock day, and the midnight split's divisor. */
const MINUTES_PER_DAY = 24 * 60

/** The incident's range, parsed. Only the wall-clock values matter; the zone never enters. */
export interface OvertimeIncidentWindow {
  readonly start: LocalDateTime
  readonly end: LocalDateTime
}

/** One `OVERTIME_ALLOWANCE` row, as the store answers it and `calculate` reads it. */
export interface AllowanceRateSlot {
  readonly overtimeDayType: OvertimeDayType | null
  /** `'HH:MM:SS'`, or null for a rate that covers the whole day. */
  readonly timeFrom: string | null
  readonly timeTo: string | null
  /** The exact decimal at `NUMERIC(10,4)`: `'50.0000'`. */
  readonly percentage: string
}

/**
 * Inputs shared by every incident in a period: the profile's work window, the period's holidays, and
 * the allowance table. Batch callers load this once per period.
 */
export interface OvertimeContext {
  readonly workStart: LocalTime
  readonly workEnd: LocalTime
  readonly workingDays: readonly DayOfWeek[]
  /** `'YYYY-MM-DD'` dates, so the domain compares text rather than object identity. */
  readonly holidayDates: ReadonlySet<string>
  /** Every `OVERTIME_ALLOWANCE` row; `calculate` narrows it to the incident's day type. */
  readonly allowanceRates: readonly AllowanceRateSlot[]
}

/** One overtime output line; a base line and its allowance line are separate entries. */
export interface OvertimeEntry {
  readonly date: LocalDate
  readonly timeFrom: LocalTime
  readonly timeTo: LocalTime
  /** Set on a base line: the hours claimed, at scale 4 and never zero. */
  readonly overtimeHours: Decimal | null
  /** Set on an allowance line: the same hours the base line claimed. */
  readonly allowanceHours: Decimal | null
  /** Set on an allowance line: the slot's percentage, at its stored scale. */
  readonly allowancePercentage: Decimal | null
  readonly isAllowanceEntry: boolean
}

/** `resolveDayType`: Sunday or a stored holiday is the Sunday/Holiday slot, Saturday its own, else weekday. */
export function overtimeDayType(date: LocalDate, holidayDates: ReadonlySet<string>): OvertimeDayType {
  const day = dayOfWeek(date)

  if (day === 'SUNDAY' || holidayDates.has(formatLocalDate(date))) {
    return 'SUNDAY_HOLIDAY'
  }

  return day === 'SATURDAY' ? 'SATURDAY' : 'WEEKDAY'
}

/**
 * `calculateOvertimeEntries`, with the incident id left to the caller: the entries
 * carry a date and times, and the response adds the id every row shares.
 *
 * An incident wholly inside the work window has no overtime segments and is refused by the
 * calculation; logging the incident itself remains valid.
 */
export function calculateOvertimeEntries(
  incident: OvertimeIncidentWindow,
  context: OvertimeContext
): OvertimeEntry[] {
  const incidentDate = incident.start.date
  const workingDay =
    context.workingDays.includes(dayOfWeek(incidentDate)) &&
    !context.holidayDates.has(formatLocalDate(incidentDate))
  const dayType = overtimeDayType(incidentDate, context.holidayDates)
  const segments = overtimeSegments(incident, context.workStart, context.workEnd, workingDay)

  if (segments.length === 0) {
    throw new IncidentDuringWorkingHoursError()
  }

  const allowanceRates = context.allowanceRates.filter(
    (rate) => rate.overtimeDayType === dayType
  )
  const entries: OvertimeEntry[] = []

  for (const [from, to] of segments) {
    for (const [dayFrom, dayTo] of splitAtMidnight(from, to)) {
      for (const sub of subSegments(dayFrom, dayTo, allowanceRates)) {
        appendEntry(incidentDate, sub, allowanceRates, entries)
      }
    }
  }

  return entries
}

/** The parts of the incident outside the work window; the whole incident on a non-working day. */
function overtimeSegments(
  incident: OvertimeIncidentWindow,
  workStart: LocalTime,
  workEnd: LocalTime,
  workingDay: boolean
): readonly (readonly [number, number])[] {
  const startMin = minutesOfDay(incident.start.time)
  let endMin = minutesOfDay(incident.end.time)

  if (endMin <= startMin) {
    endMin += MINUTES_PER_DAY
  }

  if (!workingDay) {
    return [[startMin, endMin]]
  }

  const workStartMin = minutesOfDay(workStart)
  const workEndMin = minutesOfDay(workEnd)
  const segments: (readonly [number, number])[] = []

  if (startMin < workStartMin) {
    const segmentEnd = Math.min(workStartMin, endMin)

    if (segmentEnd > startMin) {
      segments.push([startMin, segmentEnd])
    }
  }

  if (endMin > workEndMin) {
    const segmentStart = Math.max(workEndMin, startMin)

    if (endMin > segmentStart) {
      segments.push([segmentStart, endMin])
    }
  }

  return segments
}

/** One segment per civil day: an incident that crosses midnight pays each day's own line. */
function splitAtMidnight(from: number, to: number): readonly (readonly [number, number])[] {
  const result: (readonly [number, number])[] = []
  let current = from

  while (current < to) {
    const nextMidnight = (Math.floor(current / MINUTES_PER_DAY) + 1) * MINUTES_PER_DAY
    const end = Math.min(nextMidnight, to)

    result.push([current, end])
    current = end
  }

  return result
}

/** A sub-segment and the index of the rate that covers it, or `-1` for an uncovered gap. */
interface SubSegment {
  readonly from: number
  readonly to: number
  readonly rateIndex: number
}

/**
 * `computeSubSegments`: cover the segment with the day type's slots, then answer every covered slot
 * and every gap. The slots are taken in the order the table returned them, which is also the order
 * the entries come out in.
 */
function subSegments(
  from: number,
  to: number,
  allowanceRates: readonly AllowanceRateSlot[]
): SubSegment[] {
  const duration = to - from
  const covered = new Array<boolean>(duration).fill(false)
  const result: SubSegment[] = []

  allowanceRates.forEach((rate, index) => {
    const rateFrom = minutesOfDay(parseLocalTime(rate.timeFrom ?? '00:00:00'))
    let rateTo = minutesOfDay(parseLocalTime(rate.timeTo ?? '00:00:00'))

    if (rateTo <= rateFrom) {
      rateTo += MINUTES_PER_DAY
    }

    let overlapFrom = Math.max(from, rateFrom)
    let overlapTo = Math.min(to, rateTo)

    if (overlapFrom >= overlapTo) {
      overlapFrom = Math.max(from, rateFrom + MINUTES_PER_DAY)
      overlapTo = Math.min(to, rateTo + MINUTES_PER_DAY)
    }

    if (overlapFrom < overlapTo) {
      result.push({ from: overlapFrom, to: overlapTo, rateIndex: index })

      covered.fill(
        true,
        Math.max(0, overlapFrom - from),
        Math.min(covered.length, overlapTo - from)
      )
    }
  })

  let gapStart = -1

  for (let minute = 0; minute <= covered.length; minute += 1) {
    const inGap = minute < covered.length && !covered[minute]

    if (inGap && gapStart === -1) {
      gapStart = minute
    } else if (!inGap && gapStart !== -1) {
      result.push({ from: from + gapStart, to: from + minute, rateIndex: -1 })
      gapStart = -1
    }
  }

  return result
}

/**
 * `appendOvertimeEntry`: the base line always, and the allowance line only for a slot above 0%.
 * The claimed hours are the same on both, because MyHR claims the base hours and the allowance is a
 * percentage on top of them.
 */
function appendEntry(
  incidentDate: LocalDate,
  sub: SubSegment,
  allowanceRates: readonly AllowanceRateSlot[],
  entries: OvertimeEntry[]
): void {
  const hours = claimableOvertimeHours(sub.to - sub.from)
  const date = addDays(incidentDate, Math.floor(sub.from / MINUTES_PER_DAY))
  const timeFrom = timeOf(sub.from)
  const timeTo = timeOf(sub.to)

  entries.push({
    date,
    timeFrom,
    timeTo,
    overtimeHours: hours,
    allowanceHours: null,
    allowancePercentage: null,
    isAllowanceEntry: false
  })

  if (sub.rateIndex < 0) {
    return
  }

  const percentage = fromStoredDecimal(allowanceRates[sub.rateIndex]!.percentage)

  if (percentage.greaterThan(0)) {
    entries.push({
      date,
      timeFrom,
      timeTo,
      overtimeHours: null,
      allowanceHours: hours,
      allowancePercentage: percentage,
      isAllowanceEntry: true
    })
  }
}

/** `fromMinutes`, at the day's own resolution: minute 1440 is `00:00` on the next date. */
function timeOf(minutes: number): LocalTime {
  const withinDay = ((minutes % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY

  return localTime(Math.floor(withinDay / 60) % 24, withinDay % 60)
}

import { describe, expect, it } from 'vitest'
import { addDays, dayOfWeek, daysBetween, formatLocalDate, parseLocalDate } from '../../../src/main/domain/local-date'
import { parseLocalDateTime } from '../../../src/main/domain/local-date-time'
import { parseLocalTime } from '../../../src/main/domain/local-time'
import { HOURS_SCALE, formatDecimal } from '../../../src/main/domain/money'
import {
  rawStandbyHours,
  standbyDayEntries,
  standbyHours,
  type StandbyPeriod
} from '../../../src/main/domain/standby-hours'

const WORK_WINDOW = { start: parseLocalTime('09:00:00'), end: parseLocalTime('17:00:00') }

function period(start: string, end: string): StandbyPeriod {
  return { start: parseLocalDateTime(start), end: parseLocalDateTime(end) }
}

function hours(raw: number): string {
  return formatDecimal(standbyHours(raw), HOURS_SCALE)
}

function dayHours(standby: StandbyPeriod, day: string, workingDay: boolean): string {
  return hours(rawStandbyHours(standby, parseLocalDate(day), workingDay, WORK_WINDOW))
}

function totalHours(standby: StandbyPeriod, workingDays: readonly string[]): number {
  const days = daysBetween(standby.start.date, standby.end.date)
  let total = 0

  for (let offset = 0; offset <= days; offset += 1) {
    const day = formatLocalDate(addDays(standby.start.date, offset))

    total += rawStandbyHours(
      standby,
      parseLocalDate(day),
      workingDays.includes(dayOfWeek(parseLocalDate(day))),
      WORK_WINDOW
    )
  }

  return total
}

describe('standby hours', () => {
  // `standby-single-day-period`: a period that starts and ends on one day is the elapsed hours.
  it('is the elapsed hours when the period sits inside one day', () => {
    const standby = period('2025-12-03T08:00', '2025-12-03T18:00')

    expect(dayHours(standby, '2025-12-03', true)).toBe('10.0000')
  })

  // `standby-full-week-mon-to-fri`: a Monday 14:00 to Monday 14:00 week.
  it('is the part of the first day outside the work window', () => {
    const standby = period('2025-12-01T14:00', '2025-12-08T14:00')

    expect(dayHours(standby, '2025-12-01', true)).toBe('7.0000')
  })

  it('is the part of the last day before the work window', () => {
    const standby = period('2025-12-01T14:00', '2025-12-08T14:00')

    expect(dayHours(standby, '2025-12-08', true)).toBe('9.0000')
  })

  it('is a whole day in the middle, before the caller applies the 15-hour cap (#494)', () => {
    const standby = period('2025-12-01T14:00', '2025-12-08T14:00')

    expect(dayHours(standby, '2025-12-02', true)).toBe('24.0000')
    expect(dayHours(standby, '2025-12-06', false)).toBe('24.0000')
  })

  // `standby-part-time-tuesday-to-saturday`: the boundary Mondays are non-working days.
  it('is the rest of the day when a boundary day is not a working day', () => {
    const standby = period('2025-12-01T14:00', '2025-12-08T14:00')

    expect(dayHours(standby, '2025-12-01', false)).toBe('10.0000')
    expect(dayHours(standby, '2025-12-08', false)).toBe('14.0000')
  })

  it('goes through the double-then-decimal path for handovers at a minute past the hour', () => {
    const standby = period('2026-01-05T08:10', '2026-01-19T17:20')

    // preWork + postWork on the double, then the shortest string at scale 4.
    expect(dayHours(standby, '2026-01-05', true)).toBe('7.8333')
    expect(dayHours(standby, '2026-01-19', true)).toBe('9.3333')
    expect(dayHours(period('2026-01-05T09:10', '2026-01-06T00:00'), '2026-01-05', false)).toBe(
      '14.8333'
    )
  })

  describe('across daylight saving', () => {
    const MONDAY_TO_FRIDAY = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY']

    it('pays a whole day on the 23-hour spring-forward Sunday', () => {
      const standby = period('2026-03-28T22:00', '2026-03-30T06:00')

      // Amsterdam's 2026-03-29 runs 00:00 CET to 00:00 CEST: 23 real hours.
      expect(civilDayHours('2026-03-29', '+01:00', '+02:00')).toBe(23)
      expect(dayOfWeek(parseLocalDate('2026-03-29'))).toBe('SUNDAY')
      expect(dayHours(standby, '2026-03-29', false)).toBe('24.0000')
      expect(totalHours(standby, MONDAY_TO_FRIDAY)).toBe(32)
    })

    it('pays a whole day on the 25-hour autumn-back Sunday', () => {
      const standby = period('2026-10-24T22:00', '2026-10-26T06:00')

      // Amsterdam's 2026-10-25 runs 00:00 CEST to 00:00 CET: 25 real hours.
      expect(civilDayHours('2026-10-25', '+02:00', '+01:00')).toBe(25)
      expect(dayOfWeek(parseLocalDate('2026-10-25'))).toBe('SUNDAY')
      expect(dayHours(standby, '2026-10-25', false)).toBe('24.0000')
      expect(totalHours(standby, MONDAY_TO_FRIDAY)).toBe(32)
    })

    it('walks both DST weekends without losing or gaining an hour', () => {
      const spring = period('2026-03-28T22:00', '2026-03-30T06:00')
      const autumn = period('2026-10-24T22:00', '2026-10-26T06:00')

      expect([spring, autumn].map((standby) => totalHours(standby, MONDAY_TO_FRIDAY))).toEqual([
        32, 32
      ])
      expect(dayHours(spring, '2026-03-28', false)).toBe(dayHours(autumn, '2026-10-24', false))
      expect(dayHours(spring, '2026-03-30', true)).toBe(dayHours(autumn, '2026-10-26', true))
    })
  })
})

/** The real length of an Amsterdam civil day, built from the offsets either side of the change. */
function civilDayHours(day: string, fromOffset: string, toOffset: string): number {
  const next = formatLocalDate(addDays(parseLocalDate(day), 1))

  return (
    (Date.parse(`${next}T00:00:00${toOffset}`) - Date.parse(`${day}T00:00:00${fromOffset}`)) /
    3_600_000
  )
}

describe('standby day entries', () => {
  const MONDAY_TO_FRIDAY = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY']

  function entries(
    start: string,
    end: string,
    workingDays: readonly string[],
    holidays: readonly string[] = []
  ) {
    return standbyDayEntries(
      period(start, end),
      workingDays as never,
      new Set(holidays),
      WORK_WINDOW
    ).map((entry) => ({
      date: formatLocalDate(entry.date),
      dayLabel: entry.dayLabel,
      hours: formatDecimal(entry.hours, HOURS_SCALE),
      rateType: entry.rateType,
      capped: entry.capped
    }))
  }

  // `standby-full-week-mon-to-fri`: the cap, the two uncapped weekend days, both rate types.
  it('caps an interior working day at 15 and reports the cap', () => {
    const week = entries('2025-12-01T14:00', '2025-12-08T14:00', MONDAY_TO_FRIDAY)

    expect(week[0]).toEqual({
      date: '2025-12-01',
      dayLabel: 'Monday',
      hours: '7.0000',
      rateType: 'WEEKDAY_SATURDAY',
      capped: false
    })
    expect(week[1]).toEqual({
      date: '2025-12-02',
      dayLabel: 'Tuesday',
      hours: '15.0000',
      rateType: 'WEEKDAY_SATURDAY',
      capped: true
    })
    expect(week[5]).toEqual({
      date: '2025-12-06',
      dayLabel: 'Saturday',
      hours: '24.0000',
      rateType: 'WEEKDAY_SATURDAY',
      capped: false
    })
    expect(week[6]).toEqual({
      date: '2025-12-07',
      dayLabel: 'Sunday',
      hours: '24.0000',
      rateType: 'SUNDAY_HOLIDAY',
      capped: false
    })
    expect(week[7]).toEqual({
      date: '2025-12-08',
      dayLabel: 'Monday',
      hours: '9.0000',
      rateType: 'WEEKDAY_SATURDAY',
      capped: false
    })
  })

  // `standby-holiday-removes-the-15-hour-cap`: a holiday is 24 hours at the Sunday/Holiday rate.
  it('turns a working-day holiday into an uncapped Sunday/Holiday day', () => {
    const week = entries('2025-12-01T14:00', '2025-12-08T14:00', MONDAY_TO_FRIDAY, [
      '2025-12-02'
    ])

    expect(week[1]).toEqual({
      date: '2025-12-02',
      dayLabel: 'Holiday',
      hours: '24.0000',
      rateType: 'SUNDAY_HOLIDAY',
      capped: false
    })
  })

  // The `doc/` disagreement the fixtures record: a Sunday the profile works is capped like any day.
  it('caps a Sunday the profile works, at the Sunday/Holiday rate', () => {
    const week = entries('2025-12-01T14:00', '2025-12-08T14:00', ['SATURDAY', 'SUNDAY'])

    expect(week[6]).toEqual({
      date: '2025-12-07',
      dayLabel: 'Sunday',
      hours: '15.0000',
      rateType: 'SUNDAY_HOLIDAY',
      capped: true
    })
  })

  // `standby-weekend-shift-worker`: a non-working weekday is 24 hours on the Monday–Saturday rate.
  it('pays a non-working weekday 24 hours on the Monday–Saturday rate', () => {
    const week = entries('2025-12-01T14:00', '2025-12-08T14:00', ['SATURDAY', 'SUNDAY'])

    expect(week[1]).toEqual({
      date: '2025-12-02',
      dayLabel: 'Tuesday',
      hours: '24.0000',
      rateType: 'WEEKDAY_SATURDAY',
      capped: false
    })
  })

  // `standby-single-day-period`: a period inside one day is the elapsed hours, cap or no cap.
  it('keeps a single-day period at its elapsed hours', () => {
    expect(entries('2025-12-03T08:00', '2025-12-03T18:00', MONDAY_TO_FRIDAY)).toEqual([
      {
        date: '2025-12-03',
        dayLabel: 'Wednesday',
        hours: '10.0000',
        rateType: 'WEEKDAY_SATURDAY',
        capped: false
      }
    ])
  })
})

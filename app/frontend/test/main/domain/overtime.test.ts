import { describe, expect, it } from 'vitest'
import type { OvertimeDayType } from '../../../src/contract/compensation-rate'
import { IncidentDuringWorkingHoursError } from '../../../src/main/domain/errors'
import { formatLocalDate } from '../../../src/main/domain/local-date'
import { parseLocalDateTime } from '../../../src/main/domain/local-date-time'
import { formatLocalTime, parseLocalTime } from '../../../src/main/domain/local-time'
import { HOURS_SCALE, formatDecimal } from '../../../src/main/domain/money'
import {
  calculateOvertimeEntries,
  type AllowanceRateSlot,
  type OvertimeContext,
  type OvertimeEntry,
  type OvertimeIncidentWindow
} from '../../../src/main/domain/overtime'

const MONDAY_TO_FRIDAY = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY'] as const

/** The seed's 24 hourly slots, per day type: 50/0/35/50 for a weekday, 50/75 for Saturday, 100 for Sunday. */
function hourlySlots(
  overtimeDayType: OvertimeDayType,
  percentageOfHour: (hour: number) => string
): AllowanceRateSlot[] {
  return Array.from({ length: 24 }, (_, hour) => ({
    overtimeDayType,
    timeFrom: `${String(hour).padStart(2, '0')}:00:00`,
    timeTo: `${String((hour + 1) % 24).padStart(2, '0')}:00:00`,
    percentage: percentageOfHour(hour)
  }))
}

const WEEKDAY_SLOTS = hourlySlots('WEEKDAY', (hour) =>
  hour < 6 ? '50.0000' : hour < 18 ? '0.0000' : hour < 22 ? '35.0000' : '50.0000'
)
const SATURDAY_SLOTS = hourlySlots('SATURDAY', (hour) => (hour < 22 ? '50.0000' : '75.0000'))
const SUNDAY_SLOTS = hourlySlots('SUNDAY_HOLIDAY', () => '100.0000')

function context(overrides: Partial<OvertimeContext> = {}): OvertimeContext {
  return {
    workStart: parseLocalTime('09:00:00'),
    workEnd: parseLocalTime('17:00:00'),
    workingDays: MONDAY_TO_FRIDAY,
    holidayDates: new Set(),
    allowanceRates: [...WEEKDAY_SLOTS, ...SATURDAY_SLOTS, ...SUNDAY_SLOTS],
    ...overrides
  }
}

function incident(start: string, end: string): OvertimeIncidentWindow {
  return { start: parseLocalDateTime(start), end: parseLocalDateTime(end) }
}

interface Row {
  readonly date: string
  readonly timeFrom: string
  readonly timeTo: string
  readonly hours: string
  readonly percentage: string | null
  readonly allowance: boolean
}

function rows(entries: readonly OvertimeEntry[]): Row[] {
  return entries.map((entry) => ({
    date: formatLocalDate(entry.date),
    timeFrom: formatLocalTime(entry.timeFrom, { withSeconds: true }),
    timeTo: formatLocalTime(entry.timeTo, { withSeconds: true }),
    hours: formatDecimal(
      entry.isAllowanceEntry ? entry.allowanceHours! : entry.overtimeHours!,
      HOURS_SCALE
    ),
    percentage: entry.allowancePercentage?.toFixed(4) ?? null,
    allowance: entry.isAllowanceEntry
  }))
}

describe('the overtime segment calculation', () => {
  // `overtime-weekday-before-working-hours`: one base and one allowance line per hourly rate row.
  it('splits a weekday incident into a base and an allowance line per slot', () => {
    expect(rows(calculateOvertimeEntries(incident('2025-12-01T04:00', '2025-12-01T06:00'), context())))
      .toEqual([
        {
          date: '2025-12-01',
          timeFrom: '04:00:00',
          timeTo: '05:00:00',
          hours: '1.0000',
          percentage: null,
          allowance: false
        },
        {
          date: '2025-12-01',
          timeFrom: '04:00:00',
          timeTo: '05:00:00',
          hours: '1.0000',
          percentage: '50.0000',
          allowance: true
        },
        {
          date: '2025-12-01',
          timeFrom: '05:00:00',
          timeTo: '06:00:00',
          hours: '1.0000',
          percentage: null,
          allowance: false
        },
        {
          date: '2025-12-01',
          timeFrom: '05:00:00',
          timeTo: '06:00:00',
          hours: '1.0000',
          percentage: '50.0000',
          allowance: true
        }
      ])
  })

  // `overtime-saturday-two-allowance-slots`: the 50% row, then the 75% one, each rounded up on its own.
  it('crosses two Saturday slots without merging them', () => {
    expect(
      rows(calculateOvertimeEntries(incident('2025-12-06T21:00', '2025-12-06T23:30'), context()))
        .map((row) => `${row.timeFrom}-${row.timeTo} ${row.percentage}`)
    ).toEqual([
      '21:00:00-22:00:00 null',
      '21:00:00-22:00:00 50.0000',
      '22:00:00-23:00:00 null',
      '22:00:00-23:00:00 75.0000',
      '23:00:00-23:30:00 null',
      '23:00:00-23:30:00 75.0000'
    ])
  })

  // `overtime-rounds-each-rate-row-up`: 10 minutes either side of the hour is 2 hours, not 1.
  it('rounds each sub-segment up to a whole hour on its own', () => {
    const entries = calculateOvertimeEntries(incident('2025-12-01T04:50', '2025-12-01T05:10'), context())

    expect(rows(entries).filter((row) => !row.allowance).map((row) => row.hours)).toEqual([
      '1.0000',
      '1.0000'
    ])
  })

  // `overtime-crosses-midnight`: the Saturday rates survive midnight, and the date moves on.
  it('splits at midnight and keeps the day the incident started', () => {
    expect(
      rows(calculateOvertimeEntries(incident('2025-12-06T23:00', '2025-12-07T01:00'), context()))
    ).toEqual([
      {
        date: '2025-12-06',
        timeFrom: '23:00:00',
        timeTo: '00:00:00',
        hours: '1.0000',
        percentage: null,
        allowance: false
      },
      {
        date: '2025-12-06',
        timeFrom: '23:00:00',
        timeTo: '00:00:00',
        hours: '1.0000',
        percentage: '75.0000',
        allowance: true
      },
      {
        date: '2025-12-07',
        timeFrom: '00:00:00',
        timeTo: '01:00:00',
        hours: '1.0000',
        percentage: null,
        allowance: false
      },
      {
        date: '2025-12-07',
        timeFrom: '00:00:00',
        timeTo: '01:00:00',
        hours: '1.0000',
        percentage: '50.0000',
        allowance: true
      }
    ])
  })

  // `overtime-uses-the-profile-work-window`: a 0% slot emits the base line and no allowance line.
  it('emits no allowance line for a 0% slot', () => {
    const entries = calculateOvertimeEntries(
      incident('2025-12-01T15:00', '2025-12-01T17:00'),
      context({
        workStart: parseLocalTime('08:00:00'),
        workEnd: parseLocalTime('16:00:00')
      })
    )

    expect(rows(entries)).toEqual([
      {
        date: '2025-12-01',
        timeFrom: '16:00:00',
        timeTo: '17:00:00',
        hours: '1.0000',
        percentage: null,
        allowance: false
      }
    ])
  })

  // An incident wholly inside the work window has no segments and is refused.
  it('refuses an incident that falls entirely inside working hours', () => {
    expect(() =>
      calculateOvertimeEntries(incident('2025-12-01T10:00', '2025-12-01T12:00'), context())
    ).toThrow(IncidentDuringWorkingHoursError)
  })

  // A non-working day is the whole incident, priced by that day's own slots.
  it('pays the whole incident on a non-working day at that day’s rates', () => {
    const entries = calculateOvertimeEntries(incident('2025-12-06T09:00', '2025-12-06T10:30'), context())

    expect(rows(entries)).toEqual([
      {
        date: '2025-12-06',
        timeFrom: '09:00:00',
        timeTo: '10:00:00',
        hours: '1.0000',
        percentage: null,
        allowance: false
      },
      {
        date: '2025-12-06',
        timeFrom: '09:00:00',
        timeTo: '10:00:00',
        hours: '1.0000',
        percentage: '50.0000',
        allowance: true
      },
      {
        date: '2025-12-06',
        timeFrom: '10:00:00',
        timeTo: '10:30:00',
        hours: '1.0000',
        percentage: null,
        allowance: false
      },
      {
        date: '2025-12-06',
        timeFrom: '10:00:00',
        timeTo: '10:30:00',
        hours: '1.0000',
        percentage: '50.0000',
        allowance: true
      }
    ])
  })

  it('uses the Sunday/Holiday slots on a holiday, whatever weekday it falls on', () => {
    const entries = calculateOvertimeEntries(
      incident('2025-12-02T04:00', '2025-12-02T05:00'),
      context({ holidayDates: new Set(['2025-12-02']) })
    )

    expect(rows(entries).map((row) => row.percentage)).toEqual([null, '100.0000'])
  })
})

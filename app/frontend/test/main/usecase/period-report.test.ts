import { describe, expect, it, vi } from 'vitest'
import type { RateCategory } from '../../../src/contract/compensation-rate'
import {
  OnCallPeriodNotFoundError,
  ProfileNotFoundError
} from '../../../src/main/domain/errors'
import type { RateRow } from '../../../src/main/usecase/compensation-rate'
import type { IncidentRow } from '../../../src/main/usecase/incident'
import { generatePeriodReport } from '../../../src/main/usecase/on-call-period/report'
import type { HolidayRow, PeriodRow } from '../../../src/main/usecase/on-call-period'
import type { ProfileRow } from '../../../src/main/usecase/profile'

/**
 * `generatePeriodReport` (#496): the composition of the day entries
 * and the overtime calculation, the two refusals, and the once-per-period reads. The rules themselves
 * are the two calculations' tests; the golden fixtures prove the shape end to end.
 */

const PERIOD: PeriodRow = {
  id: 1,
  startDateTime: '2025-12-07T14:00',
  endDateTime: '2025-12-07T23:00',
  createdAt: '2026-01-05T14:00'
}

const WEEKEND_PERIOD: PeriodRow = {
  ...PERIOD,
  startDateTime: '2025-12-06T00:00',
  endDateTime: '2025-12-07T12:00'
}

const PROFILE: ProfileRow = {
  id: 1,
  workingDays: 'FRIDAY,MONDAY,THURSDAY,TUESDAY,WEDNESDAY',
  workStartTime: '09:00:00',
  workEndTime: '17:00:00',
  hourlyRate: '10.00',
  standbyWeekdaySaturdayPct: '0.06700',
  standbySundayHolidayPct: '0.08400',
  calendarFeedUrl: null
}

const BASE_RATE: RateRow = {
  id: 3,
  rateCategory: 'OVERTIME_BASE',
  overtimeDayType: null,
  label: 'Overtime base rate',
  timeFrom: null,
  timeTo: null,
  percentage: '100.0000'
}

const SATURDAY_RATES: RateRow[] = [
  slot('21:00:00', '22:00:00', '50.0000'),
  slot('22:00:00', '23:00:00', '75.0000')
]

function slot(timeFrom: string, timeTo: string, percentage: string): RateRow {
  return {
    id: 10,
    rateCategory: 'OVERTIME_ALLOWANCE',
    overtimeDayType: 'SATURDAY',
    label: `Saturday ${timeFrom.slice(0, 2)}`,
    timeFrom,
    timeTo,
    percentage
  }
}

function incident(id: number, startDateTime: string, endDateTime: string): IncidentRow {
  return {
    id,
    onCallPeriodId: 1,
    name: `INC-${2000 + id} Incident ${id}`,
    startDateTime,
    endDateTime,
    createdAt: '2026-01-05T14:00'
  }
}

function request(
  options: {
    readonly period?: PeriodRow | undefined
    readonly profile?: ProfileRow | undefined
    readonly holidays?: readonly HolidayRow[]
    readonly incidents?: readonly IncidentRow[]
  } = {}
) {
  const rates = {
    findByCategory: vi.fn((category: RateCategory) =>
      [BASE_RATE, ...SATURDAY_RATES].filter((row) => row.rateCategory === category)
    )
  }
  const profiles = { find: vi.fn(() => options.profile) }
  const holidays = { findByPeriodId: vi.fn(() => options.holidays ?? []) }
  const incidents = { findByPeriodId: vi.fn(() => options.incidents ?? []) }
  const periods = { findById: vi.fn(() => options.period) }

  return {
    report: generatePeriodReport(periods, holidays, profiles, incidents, rates),
    rates,
    periods,
    profiles,
    holidays,
    incidents
  }
}

describe('the period report', () => {
  it('answers an empty period with its standby lines and no overtime lines', () => {
    const { report } = request({ period: PERIOD, profile: PROFILE })

    expect(report({ id: 1 })).toEqual({
      periodId: 1,
      periodStart: '2025-12-07T14:00:00',
      periodEnd: '2025-12-07T23:00:00',
      incidentCount: 0,
      incidentIds: [],
      holidays: [],
      standbyLines: [
        {
          date: '2025-12-07',
          dayLabel: 'Sunday',
          hours: '9.0000',
          rateType: 'SUNDAY_HOLIDAY',
          capped: false
        }
      ],
      overtimeLines: []
    })
  })

  it('groups an incident’s segments into a base line and its allowance lines', () => {
    const { report } = request({
      period: WEEKEND_PERIOD,
      profile: PROFILE,
      incidents: [incident(1, '2025-12-06T21:00', '2025-12-06T23:00')]
    })

    expect(report({ id: 1 }).overtimeLines).toEqual([
      {
        date: '2025-12-06',
        isAllowanceEntry: false,
        allowancePercentage: null,
        hours: '2.0000',
        incidentIds: [1]
      },
      {
        date: '2025-12-06',
        isAllowanceEntry: true,
        allowancePercentage: '50.0000',
        hours: '1.0000',
        incidentIds: [1]
      },
      {
        date: '2025-12-06',
        isAllowanceEntry: true,
        allowancePercentage: '75.0000',
        hours: '1.0000',
        incidentIds: [1]
      }
    ])
  })

  it('lists the holidays it priced the standby days with', () => {
    const { report } = request({
      period: WEEKEND_PERIOD,
      profile: PROFILE,
      holidays: [{ date: '2025-12-06', name: 'Company day' }]
    })

    const result = report({ id: 1 })

    expect(result.holidays).toEqual([{ date: '2025-12-06', name: 'Company day' }])
    expect(result.standbyLines[0]).toMatchObject({ dayLabel: 'Holiday', hours: '24.0000' })
  })

  it('reports a missing period with its id', () => {
    const { report } = request()

    expect(() => report({ id: 42 })).toThrow(new OnCallPeriodNotFoundError(42))
  })

  it('refuses a store without a profile, as the day-entry calculation did', () => {
    const { report, rates } = request({ period: PERIOD })

    expect(() => report({ id: 1 })).toThrow(
      new ProfileNotFoundError('EngineerProfile not found')
    )
    expect(rates.findByCategory).not.toHaveBeenCalled()
  })

  it('reads the period’s rows once, however many incidents it has', () => {
    const { report, periods, profiles, holidays, incidents } = request({
      period: WEEKEND_PERIOD,
      profile: PROFILE,
      incidents: [
        incident(1, '2025-12-06T21:00', '2025-12-06T22:00'),
        incident(2, '2025-12-06T22:00', '2025-12-06T23:00'),
        incident(3, '2025-12-06T23:00', '2025-12-06T23:30')
      ]
    })

    report({ id: 1 })

    expect(periods.findById).toHaveBeenCalledTimes(1)
    expect(profiles.find).toHaveBeenCalledTimes(1)
    expect(holidays.findByPeriodId).toHaveBeenCalledTimes(1)
    expect(incidents.findByPeriodId).toHaveBeenCalledTimes(1)
  })
})

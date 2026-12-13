import { describe, expect, it, vi } from 'vitest'
import type { RateCategory } from '../../../src/contract/compensation-rate'
import {
  CompensationRateNotFoundError,
  OnCallPeriodNotFoundError,
  ProfileNotFoundError
} from '../../../src/main/domain/errors'
import type { IncidentRow } from '../../../src/main/usecase/incident'
import type { RateRow } from '../../../src/main/usecase/compensation-rate'
import { calculateEarnings } from '../../../src/main/usecase/on-call-period/earnings'
import type { HolidayRow, PeriodRow } from '../../../src/main/usecase/on-call-period'
import type { ProfileRow } from '../../../src/main/usecase/profile'

const PERIOD: PeriodRow = {
  id: 1,
  startDateTime: '2025-12-07T14:00',
  endDateTime: '2025-12-07T23:00',
  createdAt: '2026-01-05T14:00'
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

/** Two Saturday slots, which is all a 21:00–23:00 incident needs. */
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

function rateReader(rows: readonly RateRow[] = [BASE_RATE, ...SATURDAY_RATES]) {
  return {
    findByCategory: vi.fn((category: RateCategory) =>
      rows.filter((row) => row.rateCategory === category)
    )
  }
}

function request(
  options: {
    readonly period?: PeriodRow | undefined
    readonly profile?: ProfileRow | undefined
    readonly holidays?: readonly HolidayRow[]
    readonly incidents?: readonly IncidentRow[]
    readonly rates?: readonly RateRow[]
  } = {}
) {
  const rates = rateReader(options.rates)
  const profiles = { find: vi.fn(() => options.profile) }
  const holidays = { findByPeriodId: vi.fn(() => options.holidays ?? []) }
  const incidents = { findByPeriodId: vi.fn(() => options.incidents ?? []) }

  return {
    rates,
    profiles,
    holidays,
    incidents,
    earnings: calculateEarnings(
      { findById: vi.fn(() => options.period) },
      holidays,
      profiles,
      incidents,
      rates
    )
  }
}

describe('the earnings calculation', () => {
  it('prices a Sunday-only period and reports the whole total as that one line', () => {
    const { earnings } = request({ period: PERIOD, profile: PROFILE })

    expect(earnings({ id: 1 })).toEqual({
      periodId: 1,
      periodStart: '2025-12-07T14:00:00',
      periodEnd: '2025-12-07T23:00:00',
      standbyLines: [
        {
          date: '2025-12-07',
          dayLabel: 'Sunday',
          compensationLabel: 'On-call Sunday / Holiday',
          hours: '9.0000',
          amount: '12.10',
          capped: false
        }
      ],
      incidentLines: [],
      grandTotal: '12.10'
    })
  })

  it('adds an incident’s base and allowance lines to the standby total', () => {
    const { earnings } = request({
      period: { ...PERIOD, startDateTime: '2025-12-06T00:00', endDateTime: '2025-12-07T12:00' },
      profile: PROFILE,
      incidents: [
        {
          id: 1,
          onCallPeriodId: 1,
          name: 'INC-2042 Pager storm',
          startDateTime: '2025-12-06T21:00',
          endDateTime: '2025-12-06T23:00',
          createdAt: '2026-01-05T14:00'
        }
      ]
    })

    const result = earnings({ id: 1 })

    expect(result.incidentLines).toEqual([
      {
        incidentId: 1,
        incidentName: 'INC-2042 Pager storm',
        hoursSummary: '2h overtime + 1h 75% allowance + 1h 50% allowance',
        subtotal: '32.50'
      }
    ])
    // 24 Saturday hours (25.73) + 12 Sunday hours (16.13) + the incident's 32.50.
    expect(result.grandTotal).toBe('74.36')
  })

  // Each division is rounded at scale 2 before the additions. An implementation that summed first
  // and rounded only the incident subtotal would answer 32.53 (and a 74.42 total) for this input.
  it('rounds every overtime entry before summing, not only the incident subtotal', () => {
    const { earnings } = request({
      period: { ...PERIOD, startDateTime: '2025-12-06T00:00', endDateTime: '2025-12-07T12:00' },
      profile: { ...PROFILE, hourlyRate: '10.01' },
      incidents: [
        {
          id: 1,
          onCallPeriodId: 1,
          name: 'INC-2042 Pager storm',
          startDateTime: '2025-12-06T21:00',
          endDateTime: '2025-12-06T23:00',
          createdAt: '2026-01-05T14:00'
        }
      ]
    })

    const result = earnings({ id: 1 })

    expect(result.incidentLines).toEqual([
      {
        incidentId: 1,
        incidentName: 'INC-2042 Pager storm',
        hoursSummary: '2h overtime + 1h 75% allowance + 1h 50% allowance',
        subtotal: '32.54'
      }
    ])
    expect(result.grandTotal).toBe('74.43')
  })

  it('omits an incident that falls entirely inside working hours', () => {
    const { earnings } = request({
      period: { ...PERIOD, startDateTime: '2025-12-01T00:00', endDateTime: '2025-12-02T00:00' },
      profile: PROFILE,
      incidents: [
        {
          id: 1,
          onCallPeriodId: 1,
          name: 'INC-1981 Users cannot order picanha',
          startDateTime: '2025-12-01T10:00',
          endDateTime: '2025-12-01T12:00',
          createdAt: '2026-01-05T14:00'
        }
      ]
    })

    expect(earnings({ id: 1 }).incidentLines).toEqual([])
  })

  it('does not read the allowance table when the period has no incidents', () => {
    const { earnings, rates } = request({ period: PERIOD, profile: PROFILE })

    earnings({ id: 1 })

    expect(rates.findByCategory.mock.calls.map(([category]) => category)).toEqual([
      'OVERTIME_BASE'
    ])
  })

  /**
   * The four reads are the period's, not the incident's: adding a second and a third incident to the
   * same period adds no query. That is why `usecase/incident/calculate.ts` exposes the two halves of
   * that seam.
   */
  it('reads the profile, the holidays and the allowance table once for a period of several incidents', () => {
    const { earnings, rates, profiles, holidays, incidents } = request({
      period: { ...PERIOD, startDateTime: '2025-12-06T00:00', endDateTime: '2025-12-07T12:00' },
      profile: PROFILE,
      incidents: [
        {
          id: 1,
          onCallPeriodId: 1,
          name: 'INC-2042 Pager storm',
          startDateTime: '2025-12-06T21:00',
          endDateTime: '2025-12-06T22:00',
          createdAt: '2026-01-05T14:00'
        },
        {
          id: 2,
          onCallPeriodId: 1,
          name: 'INC-2043 Pager storm again',
          startDateTime: '2025-12-06T22:00',
          endDateTime: '2025-12-06T23:00',
          createdAt: '2026-01-05T14:00'
        },
        {
          id: 3,
          onCallPeriodId: 1,
          name: 'INC-2044 Certificates expired',
          startDateTime: '2025-12-06T23:00',
          endDateTime: '2025-12-06T23:30',
          createdAt: '2026-01-05T14:00'
        }
      ]
    })

    earnings({ id: 1 })

    expect(profiles.find).toHaveBeenCalledTimes(1)
    expect(holidays.findByPeriodId).toHaveBeenCalledTimes(1)
    expect(incidents.findByPeriodId).toHaveBeenCalledTimes(1)

    const categories = rates.findByCategory.mock.calls.map(([category]) => category)

    expect(categories.filter((category) => category === 'OVERTIME_BASE')).toHaveLength(1)
    expect(categories.filter((category) => category === 'OVERTIME_ALLOWANCE')).toHaveLength(1)
  })

  it('reports a missing period before it looks at anything else', () => {
    const { earnings } = request({ period: undefined, profile: undefined })

    expect(() => earnings({ id: 42 })).toThrow(new OnCallPeriodNotFoundError(42))
  })

  it('reports a missing profile with the shared calculation message', () => {
    const { earnings } = request({ period: PERIOD, profile: undefined })

    expect(() => earnings({ id: 1 })).toThrow(new ProfileNotFoundError('EngineerProfile not found'))
  })

  it('refuses a rate table without an overtime base rate', () => {
    const { earnings } = request({ period: PERIOD, profile: PROFILE, rates: [...SATURDAY_RATES] })

    expect(() => earnings({ id: 1 })).toThrow(
      new CompensationRateNotFoundError('No compensation rate found for: OVERTIME_BASE')
    )
  })

  it('treats two overtime base rates as a bug, not a rule', () => {
    const { earnings } = request({
      period: PERIOD,
      profile: PROFILE,
      rates: [BASE_RATE, { ...BASE_RATE, id: 4 }]
    })

    expect(() => earnings({ id: 1 })).toThrow(
      'Ambiguous compensation rate: expected exactly one rate for OVERTIME_BASE but found 2'
    )
  })
})

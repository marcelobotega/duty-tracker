import { describe, expect, it, vi } from 'vitest'
import type { OvertimeDayType, RateCategory } from '../../../src/contract/compensation-rate'
import {
  IncidentDuringWorkingHoursError,
  IncidentNotFoundError,
  InvalidIncidentError
} from '../../../src/main/domain/errors'
import type { RateRow } from '../../../src/main/usecase/compensation-rate'
import {
  calculateIncidentOvertime,
  loadOvertimeContext,
  overtimeEntriesFor
} from '../../../src/main/usecase/incident/calculate'
import type { IncidentRow } from '../../../src/main/usecase/incident'
import type { HolidayRow } from '../../../src/main/usecase/on-call-period'
import type { ProfileRow } from '../../../src/main/usecase/profile'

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

/** One `OVERTIME_ALLOWANCE` row, the way the store hands it over. */
function allowance(
  overtimeDayType: OvertimeDayType,
  timeFrom: string,
  timeTo: string,
  percentage: string,
  id = 10
): RateRow {
  return {
    id,
    rateCategory: 'OVERTIME_ALLOWANCE',
    overtimeDayType,
    label: `${overtimeDayType} ${timeFrom}-${timeTo}`,
    timeFrom,
    timeTo,
    percentage
  }
}

/**
 * The two weekday 50% rows a 04:00–06:00 incident lands in, plus the 0% window that must not be
 * entered. The seed holds one row per hour; two are enough to see the per-row split.
 */
const RATES: RateRow[] = [
  allowance('WEEKDAY', '04:00:00', '05:00:00', '50.0000', 10),
  allowance('WEEKDAY', '05:00:00', '06:00:00', '50.0000', 11),
  allowance('WEEKDAY', '06:00:00', '18:00:00', '0.0000', 12),
  allowance('SATURDAY', '10:00:00', '11:00:00', '50.0000', 13),
  allowance('SUNDAY_HOLIDAY', '10:00:00', '11:00:00', '100.0000', 14)
]

function incident(overrides: Partial<IncidentRow> = {}): IncidentRow {
  return {
    id: 1,
    onCallPeriodId: 1,
    name: 'INC-1981 Users cannot order picanha',
    startDateTime: '2025-12-01T04:00',
    endDateTime: '2025-12-01T06:00',
    createdAt: '2026-01-05T14:00',
    ...overrides
  }
}

function request(
  options: {
    readonly incident?: IncidentRow | undefined
    readonly profile?: ProfileRow | undefined
    readonly holidays?: readonly HolidayRow[]
    readonly rates?: readonly RateRow[]
  } = {}
) {
  const incidents = { findById: vi.fn(() => options.incident) }

  return calculateIncidentOvertime(
    incidents,
    { find: vi.fn(() => options.profile) },
    { findByPeriodId: vi.fn(() => options.holidays ?? []) },
    {
      findByCategory: vi.fn((category: RateCategory) =>
        (options.rates ?? RATES).filter((row) => row.rateCategory === category)
      )
    }
  )
}

describe('the incident overtime calculation', () => {
  // `overtime-weekday-before-working-hours`: one base and one allowance line per rate row, hours at
  // scale 4 and times at the API's seconds.
  it('answers the app OvertimeEntriesResponse for the incident’s segments', () => {
    const calculate = request({ incident: incident(), profile: PROFILE })

    expect(calculate({ id: 1 })).toEqual({
      incidentId: 1,
      entries: [
        {
          incidentId: 1,
          overtimeHours: '1.0000',
          allowanceHours: null,
          allowancePercentage: null,
          date: '2025-12-01',
          timeFrom: '04:00:00',
          timeTo: '05:00:00',
          isAllowanceEntry: false
        },
        {
          incidentId: 1,
          overtimeHours: null,
          allowanceHours: '1.0000',
          allowancePercentage: '50.0000',
          date: '2025-12-01',
          timeFrom: '04:00:00',
          timeTo: '05:00:00',
          isAllowanceEntry: true
        },
        {
          incidentId: 1,
          overtimeHours: '1.0000',
          allowanceHours: null,
          allowancePercentage: null,
          date: '2025-12-01',
          timeFrom: '05:00:00',
          timeTo: '06:00:00',
          isAllowanceEntry: false
        },
        {
          incidentId: 1,
          overtimeHours: null,
          allowanceHours: '1.0000',
          allowancePercentage: '50.0000',
          date: '2025-12-01',
          timeFrom: '05:00:00',
          timeTo: '06:00:00',
          isAllowanceEntry: true
        }
      ]
    })
  })

  // `overtime-during-working-hours-is-refused`: the refusal is the calculation's, not the row's.
  it('refuses an incident entirely inside the profile’s working hours', () => {
    const calculate = request({
      incident: incident({ startDateTime: '2025-12-01T10:00', endDateTime: '2025-12-01T11:30' }),
      profile: PROFILE
    })

    expect(() => calculate({ id: 1 })).toThrow(IncidentDuringWorkingHoursError)
  })

  // `incident-detail-refuses-a-non-positive-id`: the validator answers before the lookup.
  it('refuses a non-positive id before reading the incident', () => {
    const incidents = { findById: vi.fn(() => incident()) }

    const calculate = calculateIncidentOvertime(
      incidents,
      { find: vi.fn(() => PROFILE) },
      { findByPeriodId: vi.fn(() => []) },
      { findByCategory: vi.fn(() => RATES) }
    )

    expect(() => calculate({ id: 0 })).toThrow(InvalidIncidentError)
    expect(incidents.findById).not.toHaveBeenCalled()
  })

  it('answers INCIDENT_MISSING for an id that is not there', () => {
    const calculate = request({ incident: undefined, profile: PROFILE })

    expect(() => calculate({ id: 9 })).toThrow(IncidentNotFoundError)
  })

  /**
   * Without a profile the calculation uses a 09:00–17:00 Monday–Friday week. The no-profile case is
   * not a preference here: it is the fallback the app defines.
   */
  it('falls back to the app 09:00–17:00 Monday–Friday week without a profile', () => {
    const mondayInsideTheDefaultWindow = request({
      incident: incident({ startDateTime: '2025-12-01T10:00', endDateTime: '2025-12-01T11:00' }),
      profile: undefined
    })
    const sunday = request({
      incident: incident({ startDateTime: '2025-12-07T10:00', endDateTime: '2025-12-07T11:00' }),
      profile: undefined
    })

    expect(() => mondayInsideTheDefaultWindow({ id: 1 })).toThrow(IncidentDuringWorkingHoursError)

    expect(sunday({ id: 1 }).entries).toHaveLength(2)
    expect(
      sunday({ id: 1 }).entries.map((entry) => [entry.timeFrom, entry.timeTo, entry.allowancePercentage])
    ).toEqual([
      ['10:00:00', '11:00:00', null],
      ['10:00:00', '11:00:00', '100.0000']
    ])
  })

  /**
   * Period-constant inputs are read once: the caller reads the profile, the context reads the
   * holidays and allowance table, and then any number of incidents requires arithmetic only.
   */
  it('calculates a batch from one context load, with no per-incident reads', () => {
    const profileReader = { find: vi.fn(() => PROFILE) }
    const holidayReader = { findByPeriodId: vi.fn((): HolidayRow[] => []) }
    const rateReader = {
      findByCategory: vi.fn((category: RateCategory) =>
        RATES.filter((row) => row.rateCategory === category)
      )
    }

    const context = loadOvertimeContext(profileReader.find(), 1, holidayReader, rateReader)
    const weekday = overtimeEntriesFor(incident(), context)
    const saturday = overtimeEntriesFor(
      incident({ startDateTime: '2025-12-06T10:00', endDateTime: '2025-12-06T11:00' }),
      context
    )
    const sunday = overtimeEntriesFor(
      incident({ startDateTime: '2025-12-07T10:00', endDateTime: '2025-12-07T11:00' }),
      context
    )

    expect(weekday).toHaveLength(4)
    expect(saturday.map((entry) => entry.allowancePercentage?.toFixed(4) ?? null)).toEqual([
      null,
      '50.0000'
    ])
    expect(sunday.map((entry) => entry.allowancePercentage?.toFixed(4) ?? null)).toEqual([
      null,
      '100.0000'
    ])
    expect(profileReader.find).toHaveBeenCalledTimes(1)
    expect(holidayReader.findByPeriodId).toHaveBeenCalledTimes(1)
    expect(rateReader.findByCategory).toHaveBeenCalledTimes(1)
  })
})

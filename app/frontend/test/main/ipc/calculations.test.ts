import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import Decimal from 'decimal.js'
import type { OnCallDayEntries } from '../../../src/contract/earnings'
import type { OvertimeEntries } from '../../../src/contract/overtime'
import type { OnCallPeriodReport } from '../../../src/contract/report'
import type { Result } from '../../../src/contract/result'
import { fixedClock } from '../../../src/main/domain/clock'
import { registerOperations } from '../../../src/main/ipc'
import { createHandlers } from '../../../src/main/ipc/handlers'
import type { Store } from '../../../src/main/store'
import { TempStore } from '../store/temp-store'
import { FakeRegistrar } from './fake-registrar'
import { unavailableCalendarFeed } from '../support/calendar-feed'
import { ignoreTheme } from '../support/theme'

const SUNDAY = { startDateTime: '2025-12-07T14:00', endDateTime: '2025-12-07T23:00' }

const WEEKEND = { startDateTime: '2025-12-06T00:00', endDateTime: '2025-12-07T12:00' }

/** The envelope's success half, for a test that asserts on the body rather than on the envelope. */
function unwrap<Value>(result: Result<unknown>): Value {
  if (!result.ok) {
    throw new Error(result.error.message)
  }

  return result.data as Value
}

function sum(values: readonly string[]): Decimal {
  return values.reduce((total, value) => total.plus(value), new Decimal(0))
}

describe('the calculation operations', () => {
  let temp: TempStore
  let store: Store
  let registrar: FakeRegistrar

  const invoke = (channel: string, payload?: unknown) => registrar.invoke(channel, payload)

  beforeEach(() => {
    temp = new TempStore()
    store = temp.open()
    registrar = new FakeRegistrar()

    registerOperations(registrar, createHandlers(store, fixedClock('2026-01-05T13:00:00Z'), unavailableCalendarFeed, ignoreTheme))
  })

  afterEach(() => {
    temp.dispose()
  })

  describe('onCallPeriods:calculate', () => {
    it('answers one day entry per date of the period', async () => {
      await invoke('onCallPeriods:create', {
        startDateTime: '2025-12-03T08:00',
        endDateTime: '2025-12-03T18:00'
      })

      await expect(invoke('onCallPeriods:calculate', { id: 1 })).resolves.toEqual({
        ok: true,
        data: {
          periodId: 1,
          entries: [
            {
              date: '2025-12-03',
              dayLabel: 'Wednesday',
              hours: '10.0000',
              rateType: 'WEEKDAY_SATURDAY',
              capped: false
            }
          ]
        }
      })
    })

    it('prices a registered holiday as an uncapped Sunday/Holiday day', async () => {
      await invoke('onCallPeriods:create', {
        startDateTime: '2025-12-01T14:00',
        endDateTime: '2025-12-08T14:00'
      })
      await invoke('onCallPeriods:replaceHolidays', {
        id: 1,
        holidays: [{ date: '2025-12-02', name: 'Company day' }]
      })

      const result = await invoke('onCallPeriods:calculate', { id: 1 })

      if (!result.ok) {
        throw new Error(result.error.message)
      }

      expect((result.data as { entries: unknown[] }).entries[1]).toEqual({
        date: '2025-12-02',
        dayLabel: 'Holiday',
        hours: '24.0000',
        rateType: 'SUNDAY_HOLIDAY',
        capped: false
      })
    })

    it('reports a missing period with its id', async () => {
      await expect(invoke('onCallPeriods:calculate', { id: 42 })).resolves.toEqual({
        ok: false,
        error: { code: 'ON_CALL_PERIOD_MISSING', message: 'On-call period not found: 42' }
      })
    })

    it('refuses an id the schema cannot parse', async () => {
      await expect(invoke('onCallPeriods:calculate', { id: 'one' })).resolves.toEqual({
        ok: false,
        error: {
          code: 'VALIDATION_FAILED',
          message: 'The request did not pass validation.',
          details: [{ field: 'id', message: 'Invalid input: expected number, received string' }]
        }
      })
    })
  })

  describe('onCallPeriods:getEarnings', () => {
    it('prices a Sunday-only period at the Sunday/Holiday percentage', async () => {
      await invoke('onCallPeriods:create', SUNDAY)

      await expect(invoke('onCallPeriods:getEarnings', { id: 1 })).resolves.toEqual({
        ok: true,
        data: {
          periodId: 1,
          periodStart: '2025-12-07T14:00:00',
          periodEnd: '2025-12-07T23:00:00',
          standbyLines: [
            {
              date: '2025-12-07',
              dayLabel: 'Sunday',
              compensationLabel: 'On-call Sunday / Holiday',
              hours: '9.0000',
              amount: '1.21',
              capped: false
            }
          ],
          incidentLines: [],
          grandTotal: '1.21'
        }
      })
    })

    it('adds an incident line and reports the grand total of both halves', async () => {
      await invoke('onCallPeriods:create', WEEKEND)
      await invoke('incidents:log', {
        onCallPeriodId: 1,
        name: 'INC-2042 Pager storm',
        startDateTime: '2025-12-06T21:00',
        endDateTime: '2025-12-06T23:00'
      })

      const result = await invoke('onCallPeriods:getEarnings', { id: 1 })

      expect(result).toEqual({
        ok: true,
        data: {
          periodId: 1,
          periodStart: '2025-12-06T00:00:00',
          periodEnd: '2025-12-07T12:00:00',
          standbyLines: [
            {
              date: '2025-12-06',
              dayLabel: 'Saturday',
              compensationLabel: 'On-call Monday–Saturday',
              hours: '24.0000',
              amount: '2.57',
              capped: false
            },
            {
              date: '2025-12-07',
              dayLabel: 'Sunday',
              compensationLabel: 'On-call Sunday / Holiday',
              hours: '12.0000',
              amount: '1.61',
              capped: false
            }
          ],
          incidentLines: [
            {
              incidentId: 1,
              incidentName: 'INC-2042 Pager storm',
              hoursSummary: '2h overtime + 1h 75% allowance + 1h 50% allowance',
              subtotal: '3.25'
            }
          ],
          grandTotal: '7.43'
        }
      })
    })

    it('reports a missing period with its id', async () => {
      await expect(invoke('onCallPeriods:getEarnings', { id: 42 })).resolves.toEqual({
        ok: false,
        error: { code: 'ON_CALL_PERIOD_MISSING', message: 'On-call period not found: 42' }
      })
    })
  })

  describe('the period report operation', () => {
    it('answers an empty period as a valid report with zeroed incident totals', async () => {
      await invoke('onCallPeriods:create', SUNDAY)

      await expect(invoke('onCallPeriods:getReport', { id: 1 })).resolves.toEqual({
        ok: true,
        data: {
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
        }
      })
    })

    it('leaves an incident wholly inside working hours out of the overtime lines', async () => {
      await invoke('onCallPeriods:create', {
        startDateTime: '2025-12-03T08:00',
        endDateTime: '2025-12-03T18:00'
      })
      await invoke('incidents:log', {
        onCallPeriodId: 1,
        name: 'INC-2099 Printer jam',
        startDateTime: '2025-12-03T10:00',
        endDateTime: '2025-12-03T12:00'
      })

      const report = unwrap<OnCallPeriodReport>(await invoke('onCallPeriods:getReport', { id: 1 }))

      expect(report).toMatchObject({ incidentCount: 1, incidentIds: [1], overtimeLines: [] })
    })

    it('groups two incidents of one Saturday slot into one base and one allowance line', async () => {
      await invoke('onCallPeriods:create', WEEKEND)
      await invoke('incidents:log', {
        onCallPeriodId: 1,
        name: 'INC-2077 Disk full',
        startDateTime: '2025-12-06T09:00',
        endDateTime: '2025-12-06T09:30'
      })
      await invoke('incidents:log', {
        onCallPeriodId: 1,
        name: 'INC-2042 Pager storm',
        startDateTime: '2025-12-06T10:00',
        endDateTime: '2025-12-06T10:30'
      })

      const report = unwrap<OnCallPeriodReport>(await invoke('onCallPeriods:getReport', { id: 1 }))

      expect(report.overtimeLines).toEqual([
        {
          date: '2025-12-06',
          isAllowanceEntry: false,
          allowancePercentage: null,
          hours: '2.0000',
          incidentIds: [1, 2]
        },
        {
          date: '2025-12-06',
          isAllowanceEntry: true,
          allowancePercentage: '50.0000',
          hours: '2.0000',
          incidentIds: [1, 2]
        }
      ])
    })

    it('reconciles its lines with the two calculations it composes', async () => {
      await invoke('onCallPeriods:create', WEEKEND)
      await invoke('incidents:log', {
        onCallPeriodId: 1,
        name: 'INC-2077 Disk full',
        startDateTime: '2025-12-06T09:00',
        endDateTime: '2025-12-06T09:30'
      })
      await invoke('incidents:log', {
        onCallPeriodId: 1,
        name: 'INC-2042 Pager storm',
        startDateTime: '2025-12-06T21:00',
        endDateTime: '2025-12-06T23:00'
      })

      const report = unwrap<OnCallPeriodReport>(await invoke('onCallPeriods:getReport', { id: 1 }))
      const dayEntries = unwrap<OnCallDayEntries>(
        await invoke('onCallPeriods:calculate', { id: 1 })
      )
      const overtime = [
        unwrap<OvertimeEntries>(await invoke('incidents:calculate', { id: 1 })),
        unwrap<OvertimeEntries>(await invoke('incidents:calculate', { id: 2 }))
      ]

      // The standby half is the day-entry calculation, line for line.
      expect(report.standbyLines).toEqual(dayEntries.entries)

      // The overtime half is additive: the grouped hours are exactly the segments' claimed hours.
      const claims = overtime.flatMap((incident) => incident.entries)
      const groupedBase = sum(
        report.overtimeLines.filter((line) => !line.isAllowanceEntry).map((line) => line.hours)
      )
      const groupedAllowance = sum(
        report.overtimeLines.filter((line) => line.isAllowanceEntry).map((line) => line.hours)
      )

      expect(groupedBase.toFixed(4)).toBe(
        sum(
          claims.flatMap((entry) => (entry.overtimeHours === null ? [] : [entry.overtimeHours]))
        ).toFixed(4)
      )
      expect(groupedAllowance.toFixed(4)).toBe(
        sum(
          claims.flatMap((entry) => (entry.allowanceHours === null ? [] : [entry.allowanceHours]))
        ).toFixed(4)
      )
    })

    it('reports a missing period with its id', async () => {
      await expect(invoke('onCallPeriods:getReport', { id: 42 })).resolves.toEqual({
        ok: false,
        error: { code: 'ON_CALL_PERIOD_MISSING', message: 'On-call period not found: 42' }
      })
    })
  })
})

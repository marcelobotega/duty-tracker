import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { fixedClock } from '../../../src/main/domain/clock'
import { registerOperations } from '../../../src/main/ipc'
import { createHandlers } from '../../../src/main/ipc/handlers'
import type { Store } from '../../../src/main/store'
import { TempStore } from '../store/temp-store'
import { FakeRegistrar } from './fake-registrar'
import { unavailableCalendarFeed } from '../support/calendar-feed'
import { ignoreTheme } from '../support/theme'

/** 13:00Z is 14:00 in Amsterdam, which is the minute every created row is stamped with. */
const STAMP = '2026-01-05T14:00'
const API_STAMP = '2026-01-05T14:00:00'

const PERIOD = { startDateTime: '2025-12-01T14:00', endDateTime: '2025-12-08T14:00' }

const FAILOVER = {
  name: 'INC-1981 Database failover',
  startDateTime: '2025-12-02T02:00',
  endDateTime: '2025-12-02T04:00'
}

const CHECKOUT = {
  name: 'INC-1982 Checkout is down',
  startDateTime: '2025-12-03T20:00',
  endDateTime: '2025-12-03T22:00'
}

const body = (id: number, incident: typeof FAILOVER, onCallPeriodId = 1) => ({
  id,
  onCallPeriodId,
  name: incident.name,
  startDateTime: `${incident.startDateTime}:00`,
  endDateTime: `${incident.endDateTime}:00`,
  createdAt: API_STAMP
})

describe('the incidents operations', () => {
  let temp: TempStore
  let store: Store
  let registrar: FakeRegistrar

  const invoke = (channel: string, payload?: unknown) => registrar.invoke(channel, payload)

  const log = async (incident: typeof FAILOVER = FAILOVER) => {
    const result = await invoke('incidents:log', { onCallPeriodId: 1, ...incident })

    if (!result.ok) {
      throw new Error(`log failed: ${result.error.code} ${result.error.message}`)
    }

    return result.data as { id: number }
  }

  beforeEach(() => {
    temp = new TempStore()
    store = temp.open()
    registrar = new FakeRegistrar()

    registerOperations(registrar, createHandlers(store, fixedClock('2026-01-05T13:00:00Z'), unavailableCalendarFeed, ignoreTheme))
  })

  afterEach(() => {
    temp.dispose()
  })

  describe('log', () => {
    it('stores the incident against its period, stamped with the business clock', async () => {
      await invoke('onCallPeriods:create', PERIOD)

      await expect(invoke('incidents:log', { onCallPeriodId: 1, ...FAILOVER })).resolves.toEqual({
        ok: true,
        data: body(1, FAILOVER)
      })

      // The row keeps the minute, the response writes the seconds: one value, two formats.
      expect(store.incidents.findById(1)).toEqual({
        id: 1,
        onCallPeriodId: 1,
        ...FAILOVER,
        createdAt: STAMP
      })
    })

    it('accepts an incident wholly inside working hours', async () => {
      // 09:00–17:00 Monday–Friday: Thursday 09:00–11:00 has no overtime in it, and the log operation
      // says so by accepting it. The refusal is the calculation's (#495), not the row's.
      await invoke('onCallPeriods:create', PERIOD)

      await expect(
        invoke('incidents:log', {
          onCallPeriodId: 1,
          name: 'INC-1983 Users cannot log in',
          startDateTime: '2025-12-04T09:00',
          endDateTime: '2025-12-04T11:00'
        })
      ).resolves.toEqual({
        ok: true,
        data: body(1, {
          name: 'INC-1983 Users cannot log in',
          startDateTime: '2025-12-04T09:00',
          endDateTime: '2025-12-04T11:00'
        })
      })
    })

    it('refuses an overlap with an existing incident in the same period', async () => {
      await invoke('onCallPeriods:create', PERIOD)
      await log(FAILOVER)

      await expect(
        invoke('incidents:log', {
          onCallPeriodId: 1,
          name: 'INC-1984 Failover follow-up',
          startDateTime: '2025-12-02T03:00',
          endDateTime: '2025-12-02T05:00'
        })
      ).resolves.toEqual({
        ok: false,
        error: {
          code: 'INCIDENT_OVERLAP',
          message: 'Incident overlaps with an existing incident in the same on-call period'
        }
      })
      expect(store.incidents.count(null)).toBe(1)
    })

    it('accepts an incident that only touches the previous one’s end', async () => {
      await invoke('onCallPeriods:create', PERIOD)
      await log(FAILOVER)

      await expect(
        invoke('incidents:log', {
          onCallPeriodId: 1,
          ...CHECKOUT,
          startDateTime: '2025-12-02T04:00',
          endDateTime: '2025-12-02T06:00'
        })
      ).resolves.toMatchObject({ ok: true })
    })

    it('refuses a window outside the period, in the past or in the future', async () => {
      await invoke('onCallPeriods:create', PERIOD)

      for (const [startDateTime, endDateTime] of [
        ['2025-11-30T02:00', '2025-11-30T04:00'],
        ['2026-01-06T02:00', '2026-01-06T04:00']
      ]) {
        await expect(
          invoke('incidents:log', { onCallPeriodId: 1, ...FAILOVER, startDateTime, endDateTime })
        ).resolves.toEqual({
          ok: false,
          error: {
            code: 'INVALID_INCIDENT',
            message: 'Incident startDateTime must be within the on-call period'
          }
        })
      }
    })

    it('accepts a window in the future inside its period: there is no future rule', async () => {
      // The period starts after the pinned clock (2026-01-05T14:00).
      await invoke('onCallPeriods:create', {
        startDateTime: '2026-01-12T14:00',
        endDateTime: '2026-01-19T14:00'
      })

      await expect(
        invoke('incidents:log', {
          onCallPeriodId: 1,
          name: 'INC-1985 Scheduled maintenance',
          startDateTime: '2026-01-13T02:00',
          endDateTime: '2026-01-13T04:00'
        })
      ).resolves.toMatchObject({ ok: true })
    })

    it('refuses a payload with no name at the boundary, naming the field', async () => {
      // A missing name is reported against the required field. The contract makes it required, and a
      // screen always sends one; a blank name still gets the domain's validation message.
      await invoke('onCallPeriods:create', PERIOD)

      const result = await invoke('incidents:log', {
        onCallPeriodId: 1,
        startDateTime: FAILOVER.startDateTime,
        endDateTime: FAILOVER.endDateTime
      })

      expect(result).toMatchObject({
        ok: false,
        error: { code: 'VALIDATION_FAILED', details: [{ field: 'name' }] }
      })
    })

    it('reports a period that is not there with the app message', async () => {
      await expect(invoke('incidents:log', { onCallPeriodId: 1, ...FAILOVER })).resolves.toEqual({
        ok: false,
        error: { code: 'INVALID_INCIDENT', message: 'Period not found' }
      })
    })

    it('refuses a payload the contract’s schema does not accept, naming the field', async () => {
      await invoke('onCallPeriods:create', PERIOD)

      await expect(
        invoke('incidents:log', {
          onCallPeriodId: 1,
          ...FAILOVER,
          // An instant, not the wall-clock text the store keeps: the boundary has no field for it.
          startDateTime: '2025-12-02T02:00:00Z'
        })
      ).resolves.toMatchObject({
        ok: false,
        error: {
          code: 'VALIDATION_FAILED',
          details: [{ field: 'startDateTime', message: expect.stringContaining('wall-clock') }]
        }
      })
    })
  })

  describe('list', () => {
    beforeEach(async () => {
      await invoke('onCallPeriods:create', PERIOD)
      await invoke('onCallPeriods:create', {
        startDateTime: '2025-12-08T14:00',
        endDateTime: '2025-12-15T14:00'
      })
      await log(CHECKOUT)
      await log(FAILOVER)
      await invoke('incidents:log', {
        onCallPeriodId: 2,
        name: 'INC-1986 Handover went wrong',
        startDateTime: '2025-12-09T15:00',
        endDateTime: '2025-12-09T16:00'
      })
    })

    it('pages every incident, earliest first, with the app envelope', async () => {
      const result = await invoke('incidents:list', {})

      expect(result).toEqual({
        ok: true,
        data: {
          content: [
            body(2, FAILOVER),
            body(1, CHECKOUT),
            {
              ...body(3, {
                name: 'INC-1986 Handover went wrong',
                startDateTime: '2025-12-09T15:00',
                endDateTime: '2025-12-09T16:00'
              }),
              onCallPeriodId: 2
            }
          ],
          page: 0,
          size: 20,
          totalElements: 3,
          totalPages: 1
        }
      })
    })

    it('narrows the page and the totals to one period', async () => {
      const result = await invoke('incidents:list', { onCallPeriodId: 1, size: 1, sort: '-id' })

      expect(result).toMatchObject({
        ok: true,
        data: { content: [{ id: 2 }], page: 0, size: 1, totalElements: 2, totalPages: 2 }
      })
    })

    it('refuses a sort field outside the app whitelist', async () => {
      await expect(invoke('incidents:list', { sort: 'start_date_time' })).resolves.toEqual({
        ok: false,
        error: {
          code: 'INVALID_PAGINATION',
          message:
            "Unknown sort field 'start_date_time'. Allowed fields: [createdAt, endDateTime, id, name, onCallPeriodId, startDateTime]."
        }
      })
    })
  })

  describe('get', () => {
    it('answers the stored incident, and reports a missing one with its id', async () => {
      await invoke('onCallPeriods:create', PERIOD)
      await log(FAILOVER)

      await expect(invoke('incidents:get', { id: 1 })).resolves.toEqual({
        ok: true,
        data: body(1, FAILOVER)
      })

      await expect(invoke('incidents:get', { id: 99 })).resolves.toEqual({
        ok: false,
        error: { code: 'INCIDENT_MISSING', message: 'Incident not found: 99' }
      })

      await expect(invoke('incidents:get', { id: 0 })).resolves.toEqual({
        ok: false,
        error: { code: 'INVALID_INCIDENT', message: 'Incident id must be a positive number' }
      })
    })
  })

  describe('update', () => {
    const EDIT = {
      name: 'INC-1981 Database failover (escalated)',
      startDateTime: '2025-12-02T01:30',
      endDateTime: '2025-12-02T04:30'
    }

    it('rewrites the name and the window, keeping the period and the creation time', async () => {
      await invoke('onCallPeriods:create', PERIOD)
      await log(FAILOVER)

      await expect(invoke('incidents:update', { id: 1, ...EDIT })).resolves.toEqual({
        ok: true,
        data: body(1, EDIT)
      })
      expect(store.incidents.findById(1)).toEqual({
        id: 1,
        onCallPeriodId: 1,
        ...EDIT,
        createdAt: STAMP
      })
    })

    it('lets an incident keep its own range while it is renamed', async () => {
      await invoke('onCallPeriods:create', PERIOD)
      await log(FAILOVER)

      await expect(
        invoke('incidents:update', { id: 1, ...FAILOVER, name: 'INC-1981 Renamed' })
      ).resolves.toMatchObject({ ok: true, data: { name: 'INC-1981 Renamed' } })
    })

    it('refuses a range that overlaps another incident', async () => {
      await invoke('onCallPeriods:create', PERIOD)
      await log(FAILOVER)
      await log(CHECKOUT)

      await expect(
        invoke('incidents:update', { id: 1, ...CHECKOUT, name: 'INC-1981 Moved into INC-1982' })
      ).resolves.toEqual({
        ok: false,
        error: {
          code: 'INCIDENT_OVERLAP',
          message: 'Incident overlaps with an existing incident in the same on-call period'
        }
      })
    })

    it('reports a missing incident before it validates the values', async () => {
      await expect(invoke('incidents:update', { id: 99, ...EDIT, name: ' ' })).resolves.toEqual({
        ok: false,
        error: { code: 'INCIDENT_MISSING', message: 'Incident not found: 99' }
      })
    })
  })

  describe('calculate', () => {
    it('answers the contract’s overtime entries through the envelope', async () => {
      await invoke('onCallPeriods:create', PERIOD)
      await log({
        name: 'INC-1981 Users cannot order picanha',
        startDateTime: '2025-12-02T03:00',
        endDateTime: '2025-12-02T04:00'
      })

      await expect(invoke('incidents:calculate', { id: 1 })).resolves.toEqual({
        ok: true,
        data: {
          incidentId: 1,
          hoursSummary: '1h overtime + 1h 50% allowance',
          entries: [
            {
              incidentId: 1,
              overtimeHours: '1.0000',
              allowanceHours: null,
              allowancePercentage: null,
              date: '2025-12-02',
              timeFrom: '03:00:00',
              timeTo: '04:00:00',
              isAllowanceEntry: false
            },
            {
              incidentId: 1,
              overtimeHours: null,
              allowanceHours: '1.0000',
              allowancePercentage: '50.0000',
              date: '2025-12-02',
              timeFrom: '03:00:00',
              timeTo: '04:00:00',
              isAllowanceEntry: true
            }
          ]
        }
      })
    })

    it('refuses an incident entirely inside working hours', async () => {
      await invoke('onCallPeriods:create', PERIOD)
      await log({
        name: 'INC-1981 Users cannot order picanha',
        startDateTime: '2025-12-02T10:00',
        endDateTime: '2025-12-02T11:30'
      })

      await expect(invoke('incidents:calculate', { id: 1 })).resolves.toEqual({
        ok: false,
        error: {
          code: 'INCIDENT_DURING_WORKING_HOURS',
          message: 'All hours fall within working hours'
        }
      })
    })

    it('reports a missing incident, and refuses a non-positive id at the validator', async () => {
      await expect(invoke('incidents:calculate', { id: 99 })).resolves.toEqual({
        ok: false,
        error: { code: 'INCIDENT_MISSING', message: 'Incident not found: 99' }
      })

      await expect(invoke('incidents:calculate', { id: 0 })).resolves.toEqual({
        ok: false,
        error: { code: 'INVALID_INCIDENT', message: 'Incident id must be a positive number' }
      })
    })
  })

  describe('delete', () => {
    it('removes the incident and answers nothing', async () => {
      await invoke('onCallPeriods:create', PERIOD)
      await log(FAILOVER)

      await expect(invoke('incidents:delete', { id: 1 })).resolves.toEqual({
        ok: true,
        data: undefined
      })
      expect(store.incidents.findById(1)).toBeUndefined()
    })

    it('reports a missing incident, after the field rules', async () => {
      // The period's delete repeats quietly (#491); the incident's does not, because the
      // incident validator looks the row up first and answers 404.
      await expect(invoke('incidents:delete', { id: 99 })).resolves.toEqual({
        ok: false,
        error: { code: 'INCIDENT_MISSING', message: 'Incident not found: 99' }
      })
    })
  })
})

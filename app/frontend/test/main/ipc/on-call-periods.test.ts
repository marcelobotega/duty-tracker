import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { fixedClock } from '../../../src/main/domain/clock'
import { registerOperations } from '../../../src/main/ipc'
import { createHandlers } from '../../../src/main/ipc/handlers'
import type { Store } from '../../../src/main/store'
import { createBridge } from '../../../src/preload/bridge'
import { TempStore } from '../store/temp-store'
import { FakeRegistrar } from './fake-registrar'
import { unavailableCalendarFeed } from '../support/calendar-feed'
import { ignoreTheme } from '../support/theme'

/** 13:00Z is 14:00 in Amsterdam, which is the minute every created row is stamped with. */
const STAMP = '2026-01-05T14:00'
const API_STAMP = '2026-01-05T14:00:00'

const PERIOD = { startDateTime: '2025-12-01T14:00', endDateTime: '2025-12-08T14:00' }
const NEXT = { startDateTime: '2025-12-08T14:00', endDateTime: '2025-12-15T14:00' }
const LAST = { startDateTime: '2025-12-15T14:00', endDateTime: '2025-12-22T14:00' }

const periodBody = (
  id: number,
  range: { startDateTime: string; endDateTime: string },
  holidays: { date: string; name: string }[] = []
) => ({
  id,
  startDateTime: `${range.startDateTime}:00`,
  endDateTime: `${range.endDateTime}:00`,
  holidays,
  createdAt: API_STAMP
})

describe('the onCallPeriods operations', () => {
  let temp: TempStore
  let store: Store
  let registrar: FakeRegistrar

  const invoke = (channel: string, payload?: unknown) => registrar.invoke(channel, payload)

  const create = async (range: { startDateTime: string; endDateTime: string }) => {
    const result = await invoke('onCallPeriods:create', range)

    if (!result.ok) {
      throw new Error(`create failed: ${result.error.code} ${result.error.message}`)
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

  describe('create', () => {
    it('stores the range, stamps it with the business clock and answers it in the API’s text', async () => {
      await expect(invoke('onCallPeriods:create', PERIOD)).resolves.toEqual({
        ok: true,
        data: periodBody(1, PERIOD)
      })

      // The row keeps the minute, the response writes the seconds: one value, two formats.
      expect(store.periods.findById(1)).toEqual({ id: 1, ...PERIOD, createdAt: STAMP })
    })

    it('refuses a period that overlaps an existing one by an hour', async () => {
      await create(PERIOD)

      await expect(
        invoke('onCallPeriods:create', {
          startDateTime: '2025-12-08T13:00',
          endDateTime: '2025-12-09T13:00'
        })
      ).resolves.toEqual({
        ok: false,
        error: {
          code: 'ON_CALL_PERIOD_OVERLAP',
          message: 'The requested period overlaps with an existing on-call period.'
        }
      })
    })

    it('accepts a period that only touches the boundary of the previous one', async () => {
      // The overlap query is strict on both sides, so back-to-back periods are legal — the rotation
      // the app is built around is exactly this shape.
      await create(PERIOD)

      await expect(invoke('onCallPeriods:create', NEXT)).resolves.toEqual({
        ok: true,
        data: periodBody(2, NEXT)
      })
    })

    it('refuses a period shorter than an hour, and one that ends before it starts', async () => {
      await expect(
        invoke('onCallPeriods:create', {
          startDateTime: '2025-12-01T14:00',
          endDateTime: '2025-12-01T14:59'
        })
      ).resolves.toEqual({
        ok: false,
        error: { code: 'INVALID_ON_CALL_PERIOD', message: 'Period must be at least 1 hour' }
      })

      await expect(
        invoke('onCallPeriods:create', {
          startDateTime: '2025-12-01T14:00',
          endDateTime: '2025-12-01T13:00'
        })
      ).resolves.toEqual({
        ok: false,
        error: {
          code: 'INVALID_ON_CALL_PERIOD',
          message: 'endDateTime must be after startDateTime'
        }
      })
    })

    it('refuses a date the calendar does not have, in the schema, with the field path', async () => {
      // '2026-02-30' has the shape of a timestamp and names a day that never existed. Reaching the
      // parser would throw a RangeError, which the boundary can only answer as INTERNAL.
      await expect(
        invoke('onCallPeriods:create', {
          startDateTime: '2026-02-30T10:00',
          endDateTime: '2026-03-02T10:00'
        })
      ).resolves.toEqual({
        ok: false,
        error: {
          code: 'VALIDATION_FAILED',
          message: expect.any(String),
          details: [{ field: 'startDateTime', message: expect.any(String) }]
        }
      })
    })

    it('refuses a payload whose timestamps are not the store’s form', async () => {
      await expect(
        invoke('onCallPeriods:create', { startDateTime: '2025-12-01', endDateTime: '2025-12-08' })
      ).resolves.toEqual({
        ok: false,
        error: {
          code: 'VALIDATION_FAILED',
          message: expect.any(String),
          details: [
            { field: 'startDateTime', message: expect.any(String) },
            { field: 'endDateTime', message: expect.any(String) }
          ]
        }
      })
    })
  })

  describe('get', () => {
    it('answers the period with its holidays, in date order', async () => {
      const { id } = await create(PERIOD)
      store.holidays.create({ onCallPeriodId: id, name: 'Later', date: '2025-12-05' })
      store.holidays.create({ onCallPeriodId: id, name: 'Earlier', date: '2025-12-02' })

      await expect(invoke('onCallPeriods:get', { id })).resolves.toEqual({
        ok: true,
        data: periodBody(id, PERIOD, [
          { date: '2025-12-02', name: 'Earlier' },
          { date: '2025-12-05', name: 'Later' }
        ])
      })
    })

    it('reports ON_CALL_PERIOD_MISSING with the id, rather than an empty period', async () => {
      await expect(invoke('onCallPeriods:get', { id: 99 })).resolves.toEqual({
        ok: false,
        error: { code: 'ON_CALL_PERIOD_MISSING', message: 'On-call period not found: 99' }
      })
    })
  })

  describe('holidays', () => {
    const OUTSIDE = 'Holiday date must fall within the on-call period 2025-12-01 to 2025-12-08'

    it('reads the period’s stored set in date order', async () => {
      const { id } = await create(PERIOD)
      store.holidays.create({ onCallPeriodId: id, name: 'Sinterklaas', date: '2025-12-05' })
      store.holidays.create({ onCallPeriodId: id, name: 'Company day', date: '2025-12-02' })

      await expect(invoke('onCallPeriods:getHolidays', { id })).resolves.toEqual({
        ok: true,
        data: [
          { date: '2025-12-02', name: 'Company day' },
          { date: '2025-12-05', name: 'Sinterklaas' }
        ]
      })
    })

    it('reports ON_CALL_PERIOD_MISSING when the period is not stored', async () => {
      await expect(invoke('onCallPeriods:getHolidays', { id: 42 })).resolves.toEqual({
        ok: false,
        error: { code: 'ON_CALL_PERIOD_MISSING', message: 'On-call period not found: 42' }
      })
    })

    it('replaces the set wholesale and answers it as submitted, while the read sorts it', async () => {
      const { id } = await create(PERIOD)
      store.holidays.create({ onCallPeriodId: id, name: 'Old day', date: '2025-12-02' })

      // The replace echoes the request's order; the read is what answers date order. Both are
      // asserted, because a replace that sorted here would diverge invisibly.
      await expect(
        invoke('onCallPeriods:replaceHolidays', {
          id,
          holidays: [
            { date: '2025-12-05', name: 'Sinterklaas' },
            { date: '2025-12-03', name: 'Company day' }
          ]
        })
      ).resolves.toEqual({
        ok: true,
        data: [
          { date: '2025-12-05', name: 'Sinterklaas' },
          { date: '2025-12-03', name: 'Company day' }
        ]
      })

      // The old row is gone and the period's detail body answers the stored set: replaced, not merged.
      await expect(invoke('onCallPeriods:get', { id })).resolves.toEqual({
        ok: true,
        data: periodBody(id, PERIOD, [
          { date: '2025-12-03', name: 'Company day' },
          { date: '2025-12-05', name: 'Sinterklaas' }
        ])
      })
    })

    it('accepts an empty set and clears the holidays', async () => {
      const { id } = await create(PERIOD)
      store.holidays.create({ onCallPeriodId: id, name: 'Company day', date: '2025-12-02' })

      await expect(invoke('onCallPeriods:replaceHolidays', { id, holidays: [] })).resolves.toEqual({
        ok: true,
        data: []
      })

      expect(store.holidays.findByPeriodId(id)).toEqual([])
    })

    it('refuses a date outside the period, carrying the row in the field path', async () => {
      const { id } = await create(PERIOD)
      store.holidays.create({ onCallPeriodId: id, name: 'Company day', date: '2025-12-02' })

      await expect(
        invoke('onCallPeriods:replaceHolidays', {
          id,
          holidays: [
            { date: '2025-12-03', name: 'Inside' },
            { date: '2025-12-09', name: 'Past the end' }
          ]
        })
      ).resolves.toEqual({
        ok: false,
        error: {
          code: 'HOLIDAY_DATE_OUT_OF_PERIOD',
          message: OUTSIDE,
          details: [{ field: 'holidays.1.date', message: OUTSIDE }]
        }
      })

      // The refusal happened before the transaction: the stored set is the one it was.
      expect(store.holidays.findByPeriodId(id).map((holiday) => holiday.name)).toEqual([
        'Company day'
      ])
    })

    it('refuses a repeated date with the app message, at the row that repeats it', async () => {
      const { id } = await create(PERIOD)

      await expect(
        invoke('onCallPeriods:replaceHolidays', {
          id,
          holidays: [
            { date: '2025-12-02', name: 'Company day' },
            { date: '2025-12-02', name: 'Company day again' }
          ]
        })
      ).resolves.toEqual({
        ok: false,
        error: {
          code: 'HOLIDAY_ALREADY_REGISTERED',
          message: 'Holiday already registered for this date',
          details: [
            { field: 'holidays.1.date', message: 'Holiday already registered for this date' }
          ]
        }
      })

      expect(store.holidays.findByPeriodId(id)).toEqual([])
    })

    it('refuses a holiday whose date the calendar does not have, before the use case runs', async () => {
      const { id } = await create(PERIOD)

      await expect(
        invoke('onCallPeriods:replaceHolidays', {
          id,
          holidays: [{ date: '2026-02-30', name: 'Never' }]
        })
      ).resolves.toEqual({
        ok: false,
        error: {
          code: 'VALIDATION_FAILED',
          message: expect.any(String),
          details: [{ field: 'holidays.0.date', message: expect.any(String) }]
        }
      })
    })

    it('reports ON_CALL_PERIOD_MISSING when replacing holidays for a period that is not stored', async () => {
      await expect(
        invoke('onCallPeriods:replaceHolidays', {
          id: 42,
          holidays: [{ date: '2025-12-02', name: 'Company day' }]
        })
      ).resolves.toEqual({
        ok: false,
        error: { code: 'ON_CALL_PERIOD_MISSING', message: 'On-call period not found: 42' }
      })
    })
  })

  describe('list', () => {
    it('answers the newest period first, with the app page arithmetic', async () => {
      const first = await create(PERIOD)
      const second = await create(NEXT)
      const third = await create(LAST)

      store.holidays.create({ onCallPeriodId: first.id, name: 'Company day', date: '2025-12-02' })

      await expect(invoke('onCallPeriods:list', {})).resolves.toEqual({
        ok: true,
        data: {
          content: [
            periodBody(third.id, LAST),
            periodBody(second.id, NEXT),
            periodBody(first.id, PERIOD, [{ date: '2025-12-02', name: 'Company day' }])
          ],
          page: 0,
          size: 20,
          totalElements: 3,
          totalPages: 1
        }
      })
    })

    it('pages and sorts the way the query asks, with the id tie-breaker last', async () => {
      const first = await create(PERIOD)
      const second = await create(NEXT)
      const third = await create(LAST)

      await expect(
        invoke('onCallPeriods:list', { page: 1, size: 2, sort: 'endDateTime,asc' })
      ).resolves.toEqual({
        ok: true,
        data: {
          content: [periodBody(third.id, LAST)],
          page: 1,
          size: 2,
          totalElements: 3,
          totalPages: 2
        }
      })

      // Every row is stamped with the same minute, so only the tie-breaker can order them.
      const byCreation = await invoke('onCallPeriods:list', { sort: 'createdAt,desc' })

      expect(byCreation).toEqual({
        ok: true,
        data: {
          content: [
            periodBody(first.id, PERIOD),
            periodBody(second.id, NEXT),
            periodBody(third.id, LAST)
          ],
          page: 0,
          size: 20,
          totalElements: 3,
          totalPages: 1
        }
      })
    })

    it('answers an empty page with totalPages 0', async () => {
      await expect(invoke('onCallPeriods:list', {})).resolves.toEqual({
        ok: true,
        data: { content: [], page: 0, size: 20, totalElements: 0, totalPages: 0 }
      })
    })

    it('refuses a sort field outside the whitelist instead of ignoring it', async () => {
      await expect(invoke('onCallPeriods:list', { sort: 'bogus' })).resolves.toEqual({
        ok: false,
        error: {
          code: 'INVALID_PAGINATION',
          message:
            "Unknown sort field 'bogus'. Allowed fields: [createdAt, endDateTime, id, startDateTime]."
        }
      })
    })

    it('refuses a page or size the operation does not accept, pointing at the field', async () => {
      await expect(invoke('onCallPeriods:list', { page: -1 })).resolves.toEqual({
        ok: false,
        error: {
          code: 'VALIDATION_FAILED',
          message: expect.any(String),
          details: [{ field: 'page', message: expect.any(String) }]
        }
      })

      await expect(invoke('onCallPeriods:list', { size: 101 })).resolves.toEqual({
        ok: false,
        error: {
          code: 'VALIDATION_FAILED',
          message: expect.any(String),
          details: [{ field: 'size', message: expect.any(String) }]
        }
      })
    })
  })

  describe('update', () => {
    it('rewrites the range and keeps the row’s creation time', async () => {
      const { id } = await create(PERIOD)

      await expect(
        invoke('onCallPeriods:update', {
          id,
          startDateTime: '2025-12-02T09:00',
          endDateTime: '2025-12-09T09:00'
        })
      ).resolves.toEqual({
        ok: true,
        data: periodBody(id, { startDateTime: '2025-12-02T09:00', endDateTime: '2025-12-09T09:00' })
      })

      expect(store.periods.findById(id)).toEqual({
        id,
        startDateTime: '2025-12-02T09:00',
        endDateTime: '2025-12-09T09:00',
        createdAt: STAMP
      })
    })

    it('does not count the row being updated as an overlap', async () => {
      const { id } = await create(PERIOD)
      await create(NEXT)

      await expect(invoke('onCallPeriods:update', { id, ...PERIOD })).resolves.toEqual({
        ok: true,
        data: periodBody(id, PERIOD)
      })
    })

    it('refuses a range that overlaps another period', async () => {
      const { id } = await create(PERIOD)
      await create(NEXT)

      await expect(
        invoke('onCallPeriods:update', { id, startDateTime: '2025-12-08T13:00', endDateTime: '2025-12-09T13:00' })
      ).resolves.toEqual({
        ok: false,
        error: {
          code: 'ON_CALL_PERIOD_OVERLAP',
          message: 'The requested period overlaps with an existing on-call period.'
        }
      })
    })

    it('prunes the holidays the new range no longer covers', async () => {
      const { id } = await create(PERIOD)
      store.holidays.create({ onCallPeriodId: id, name: 'Inside', date: '2025-12-05' })
      store.holidays.create({ onCallPeriodId: id, name: 'Past the new end', date: '2025-12-06' })

      const result = await invoke('onCallPeriods:update', {
        id,
        startDateTime: '2025-12-01T14:00',
        endDateTime: '2025-12-05T14:00'
      })

      expect(result).toEqual({
        ok: true,
        data: periodBody(
          id,
          { startDateTime: '2025-12-01T14:00', endDateTime: '2025-12-05T14:00' },
          [{ date: '2025-12-05', name: 'Inside' }]
        )
      })
    })

    it('reports ON_CALL_PERIOD_MISSING for an id that is not stored', async () => {
      await expect(
        invoke('onCallPeriods:update', { id: 42, ...PERIOD })
      ).resolves.toEqual({
        ok: false,
        error: { code: 'ON_CALL_PERIOD_MISSING', message: 'On-call period not found: 42' }
      })
    })
  })

  describe('delete', () => {
    it('removes the period with its holidays and incidents through the cascade', async () => {
      const { id } = await create(PERIOD)
      store.holidays.create({ onCallPeriodId: id, name: 'Company day', date: '2025-12-02' })
      store.incidents.create({
        onCallPeriodId: id,
        name: 'INC-1 Database failover',
        startDateTime: '2025-12-03T02:00',
        endDateTime: '2025-12-03T04:00',
        createdAt: STAMP
      })

      await expect(invoke('onCallPeriods:delete', { id })).resolves.toEqual({
        ok: true,
        data: undefined
      })

      expect(store.periods.findById(id)).toBeUndefined()
      expect(store.holidays.findByPeriodId(id)).toEqual([])
      expect(store.incidents.findByPeriodId(id)).toEqual([])
    })

    it('answers the same way when the period is already gone', async () => {
      await expect(invoke('onCallPeriods:delete', { id: 7 })).resolves.toEqual({
        ok: true,
        data: undefined
      })
    })
  })

  it('carries the operations from the store to the preload bridge in one call', async () => {
    // The chain the window uses, minus Electron: the real bridge over the real registry over a real
    // database file, with both schemas parsing in between.
    const bridge = createBridge((channel, payload) => registrar.invoke(channel, payload), () => () => {})

    await expect(
      bridge.onCallPeriods.create({ startDateTime: '2025-12-01T14:00', endDateTime: '2025-12-08T14:00' })
    ).resolves.toEqual({ ok: true, data: periodBody(1, PERIOD) })

    await expect(bridge.onCallPeriods.list({})).resolves.toEqual({
      ok: true,
      data: {
        content: [periodBody(1, PERIOD)],
        page: 0,
        size: 20,
        totalElements: 1,
        totalPages: 1
      }
    })

    await expect(
      bridge.onCallPeriods.replaceHolidays({
        id: 1,
        holidays: [{ date: '2025-12-02', name: 'Company day' }]
      })
    ).resolves.toEqual({ ok: true, data: [{ date: '2025-12-02', name: 'Company day' }] })

    await expect(bridge.onCallPeriods.getHolidays({ id: 1 })).resolves.toEqual({
      ok: true,
      data: [{ date: '2025-12-02', name: 'Company day' }]
    })
  })
})

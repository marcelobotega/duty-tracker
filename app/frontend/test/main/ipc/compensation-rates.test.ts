import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CompensationRateList } from '../../../src/contract/compensation-rate'
import { fixedClock } from '../../../src/main/domain/clock'
import { registerOperations } from '../../../src/main/ipc'
import { createHandlers } from '../../../src/main/ipc/handlers'
import type { Store } from '../../../src/main/store'
import { TempStore } from '../store/temp-store'
import { FakeRegistrar } from './fake-registrar'
import { unavailableCalendarFeed } from '../support/calendar-feed'
import { ignoreTheme } from '../support/theme'

const NEW_RATE = {
  overtimeDayType: 'WEEKDAY',
  label: 'Weekday 22:30-22:45',
  timeFrom: '22:30',
  timeTo: '22:45',
  percentage: '62.5'
} as const

describe('the compensationRates operations', () => {
  let temp: TempStore
  let store: Store
  let registrar: FakeRegistrar

  const invoke = (channel: string, payload?: unknown) => registrar.invoke(channel, payload)

  /** The list answer, so a test can read a page without narrowing the envelope every time. */
  const list = async (payload?: unknown): Promise<CompensationRateList> => {
    const result = await invoke('compensationRates:list', payload)

    if (!result.ok) {
      throw new Error(`list failed: ${result.error.code} ${result.error.message}`)
    }

    return result.data as CompensationRateList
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

  describe('list', () => {
    it('answers the default page in id order, with the seed’s arithmetic around it', async () => {
      const page = await list()

      expect(page).toMatchObject({ page: 0, size: 20, totalElements: 75, totalPages: 4 })
      expect(page.content).toHaveLength(20)
      expect(page.content[0]).toEqual({
        id: 1,
        rateCategory: 'ONCALL_WEEKDAY_SATURDAY',
        overtimeDayType: null,
        label: 'On-call Monday–Saturday',
        timeFrom: null,
        timeTo: null,
        percentage: '0.0000'
      })
      // The first allowance row: the slot leaves the column's seconds and the boundary's minutes.
      expect(page.content[3]).toEqual({
        id: 4,
        rateCategory: 'OVERTIME_ALLOWANCE',
        overtimeDayType: 'WEEKDAY',
        label: 'Weekday 00:00-01:00',
        timeFrom: '00:00',
        timeTo: '01:00',
        percentage: '50.0000'
      })
    })

    it('pages from the offset and keeps the whole table in the totals', async () => {
      const page = await list({ page: 3, size: 20 })

      expect(page.content.map((rate) => rate.id)).toEqual([
        61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75
      ])
      expect(page).toMatchObject({ page: 3, size: 20, totalElements: 75, totalPages: 4 })
    })

    it('sorts on the whitelist, with the id order the query names and no appended tie-breaker', async () => {
      const byPercentage = await list({ sort: 'percentage,desc;id,asc', size: 5 })
      const byTimeFrom = await list({ sort: 'timeFrom,asc;id,asc', size: 5 })

      // Percentage is compared as a number: as TEXT, '75.0000' would come before '100.0000'.
      expect(byPercentage.content.map((rate) => rate.id)).toEqual([3, 52, 53, 54, 55])
      // the database puts NULLs last in an ascending sort; the three base rates are the last rows.
      expect(byTimeFrom.content.map((rate) => rate.id)).toEqual([4, 28, 52, 5, 29])
    })

    it('refuses a sort field outside the whitelist with the app message', async () => {
      await expect(invoke('compensationRates:list', { sort: 'secretField' })).resolves.toEqual({
        ok: false,
        error: {
          code: 'INVALID_PAGINATION',
          message:
            "Unknown sort field 'secretField'. Allowed fields: [id, label, overtimeDayType, percentage, rateCategory, timeFrom, timeTo]."
        }
      })
    })

    it('refuses a page size the binding would have refused', async () => {
      await expect(invoke('compensationRates:list', { size: 101 })).resolves.toMatchObject({
        ok: false,
        error: {
          code: 'VALIDATION_FAILED',
          details: [{ field: 'size', message: expect.any(String) }]
        }
      })
    })
  })

  describe('create', () => {
    it('writes an OVERTIME_ALLOWANCE slot and answers it as stored', async () => {
      await expect(invoke('compensationRates:create', NEW_RATE)).resolves.toEqual({
        ok: true,
        data: {
          id: 76,
          rateCategory: 'OVERTIME_ALLOWANCE',
          overtimeDayType: 'WEEKDAY',
          label: 'Weekday 22:30-22:45',
          timeFrom: '22:30',
          timeTo: '22:45',
          percentage: '62.5000'
        }
      })

      // The column keeps seconds and the column's scale; only the boundary speaks minutes.
      expect(store.rates.findById(76)).toEqual({
        id: 76,
        rateCategory: 'OVERTIME_ALLOWANCE',
        overtimeDayType: 'WEEKDAY',
        label: 'Weekday 22:30-22:45',
        timeFrom: '22:30:00',
        timeTo: '22:45:00',
        percentage: '62.5000'
      })
    })

    it('rounds the percentage at NUMERIC(10,4)', async () => {
      await expect(
        invoke('compensationRates:create', { ...NEW_RATE, percentage: '62.34567' })
      ).resolves.toMatchObject({ ok: true, data: { percentage: '62.3457' } })
    })

    it('refuses a percentage the NUMERIC(10,4) column could not hold', async () => {
      // A million is one digit too wide; the check runs on the rounded value, so 999999.99995 is
      // refused as the 1000000.0000 it becomes.
      const overWide = {
        code: 'INVALID_COMPENSATION_RATE',
        message: 'percentage must be less than 1000000',
        details: [{ field: 'percentage', message: 'percentage must be less than 1000000' }]
      }

      await expect(
        invoke('compensationRates:create', { ...NEW_RATE, percentage: '999999.99995' })
      ).resolves.toEqual({ ok: false, error: overWide })

      await expect(
        invoke('compensationRates:update', { id: 4, label: 'x', percentage: '1000000.0000' })
      ).resolves.toEqual({ ok: false, error: overWide })
    })

    it('refuses a slot that repeats one already in the table, comparing times not text', async () => {
      // The seed's row is 18:00:00-19:00:00 and the payload says 18:00-19:00: one time slot in two
      // different string forms.
      await expect(
        invoke('compensationRates:create', {
          ...NEW_RATE,
          label: 'Another 18:00 slot',
          timeFrom: '18:00',
          timeTo: '19:00'
        })
      ).resolves.toEqual({
        ok: false,
        error: {
          code: 'DUPLICATE_COMPENSATION_RATE',
          message:
            'An OVERTIME_ALLOWANCE rate already exists for overtimeDayType=WEEKDAY timeFrom=18:00 timeTo=19:00'
        }
      })

      expect(store.rates.count()).toBe(75)
    })

    it('refuses a payload without a day type, with the field that is missing', async () => {
      const withoutDayType = {
        label: NEW_RATE.label,
        timeFrom: NEW_RATE.timeFrom,
        timeTo: NEW_RATE.timeTo,
        percentage: NEW_RATE.percentage
      }

      await expect(invoke('compensationRates:create', withoutDayType)).resolves.toEqual({
        ok: false,
        error: {
          code: 'INVALID_COMPENSATION_RATE',
          message: 'overtimeDayType is required',
          details: [{ field: 'overtimeDayType', message: 'overtimeDayType is required' }]
        }
      })
    })

    it('refuses a payload without both slot boundaries', async () => {
      await expect(
        invoke('compensationRates:create', { ...NEW_RATE, timeFrom: null })
      ).resolves.toEqual({
        ok: false,
        error: {
          code: 'INVALID_COMPENSATION_RATE',
          message: 'timeFrom and timeTo are required',
          details: [{ field: 'timeFrom', message: 'timeFrom and timeTo are required' }]
        }
      })
    })

    it('refuses a boundary the boundary itself cannot read, before the use case runs', async () => {
      await expect(
        invoke('compensationRates:create', { ...NEW_RATE, timeFrom: '8:00' })
      ).resolves.toMatchObject({
        ok: false,
        error: {
          code: 'VALIDATION_FAILED',
          details: [{ field: 'timeFrom', message: expect.any(String) }]
        }
      })
    })
  })

  describe('update', () => {
    it('writes the label and percentage and leaves the slot alone', async () => {
      await expect(
        invoke('compensationRates:update', {
          id: 4,
          label: 'Weekday 00:00-01:00 (edited)',
          percentage: '62.5'
        })
      ).resolves.toEqual({
        ok: true,
        data: {
          id: 4,
          rateCategory: 'OVERTIME_ALLOWANCE',
          overtimeDayType: 'WEEKDAY',
          label: 'Weekday 00:00-01:00 (edited)',
          timeFrom: '00:00',
          timeTo: '01:00',
          percentage: '62.5000'
        }
      })

      expect(store.rates.findById(4)).toMatchObject({
        timeFrom: '00:00:00',
        timeTo: '01:00:00',
        rateCategory: 'OVERTIME_ALLOWANCE'
      })
    })

    it('refuses a rate that does not exist', async () => {
      await expect(
        invoke('compensationRates:update', {
          id: 9999,
          label: 'Nobody’s rate',
          percentage: '50.0'
        })
      ).resolves.toEqual({
        ok: false,
        error: { code: 'COMPENSATION_RATE_MISSING', message: 'Rate not found: 9999' }
      })
    })

    it('refuses a negative percentage at the boundary, keeping the column unsigned', async () => {
      await expect(
        invoke('compensationRates:update', { id: 4, label: 'x', percentage: '-1.0000' })
      ).resolves.toMatchObject({
        ok: false,
        error: {
          code: 'VALIDATION_FAILED',
          details: [{ field: 'percentage', message: expect.any(String) }]
        }
      })
    })

    it('refuses an update without a label, because the column is NOT NULL', async () => {
      await expect(
        invoke('compensationRates:update', { id: 4, percentage: '50.0000' })
      ).resolves.toMatchObject({
        ok: false,
        error: {
          code: 'VALIDATION_FAILED',
          details: [{ field: 'label', message: expect.any(String) }]
        }
      })
    })
  })

  describe('delete', () => {
    it('deletes an allowance slot and answers with no data, the app 204', async () => {
      await expect(invoke('compensationRates:delete', { id: 4 })).resolves.toEqual({
        ok: true,
        data: undefined
      })

      expect(store.rates.findById(4)).toBeUndefined()
      expect(store.rates.count()).toBe(74)
    })

    it('refuses the base rates, naming the id', async () => {
      await expect(invoke('compensationRates:delete', { id: 1 })).resolves.toEqual({
        ok: false,
        error: {
          code: 'PROTECTED_COMPENSATION_RATE',
          message:
            'Compensation rate 1 is protected and cannot be deleted; only OVERTIME_ALLOWANCE rates may be deleted'
        }
      })

      expect(store.rates.findById(1)).toBeDefined()
    })

    it('refuses a rate that is not there, and a second delete of the one that was', async () => {
      await expect(invoke('compensationRates:delete', { id: 9999 })).resolves.toEqual({
        ok: false,
        error: { code: 'COMPENSATION_RATE_MISSING', message: 'Rate not found: 9999' }
      })

      await invoke('compensationRates:delete', { id: 4 })

      await expect(invoke('compensationRates:delete', { id: 4 })).resolves.toEqual({
        ok: false,
        error: { code: 'COMPENSATION_RATE_MISSING', message: 'Rate not found: 4' }
      })
    })
  })
})

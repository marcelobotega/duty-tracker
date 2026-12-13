import { describe, expect, it, vi } from 'vitest'
import { OnCallPeriodNotFoundError } from '../../../src/main/domain/errors'
import {
  getHolidays,
  replaceHolidays,
  type HolidayRow,
  type PeriodRow
} from '../../../src/main/usecase/on-call-period'

const PERIOD: PeriodRow = {
  id: 1,
  startDateTime: '2025-12-01T14:00',
  endDateTime: '2025-12-08T14:00',
  createdAt: '2026-01-05T14:00'
}

/** A period row in the store's text, with a holiday row as the repository answers it. */
const stored = (date: string, name: string): HolidayRow & { id: number; onCallPeriodId: number } => ({
  id: 7,
  onCallPeriodId: PERIOD.id,
  date,
  name
})

const periods = (found: PeriodRow | undefined = PERIOD) => ({
  findById: vi.fn((id: number) => (found !== undefined && id === found.id ? found : undefined))
})

describe('the holiday use cases', () => {
  describe('getHolidays', () => {
    it('answers date and name, dropping the id and the period the row belongs to', () => {
      const read = getHolidays(periods(), {
        findByPeriodId: () => [stored('2025-12-02', 'Company day'), stored('2025-12-05', 'Sinterklaas')]
      })

      expect(read({ id: PERIOD.id })).toEqual([
        { date: '2025-12-02', name: 'Company day' },
        { date: '2025-12-05', name: 'Sinterklaas' }
      ])
    })

    it('reports a missing period with its id, rather than an empty list', () => {
      const findByPeriodId = vi.fn(() => [])

      expect(() => getHolidays(periods(undefined), { findByPeriodId })({ id: 42 })).toThrow(
        new OnCallPeriodNotFoundError(42)
      )
      expect(findByPeriodId).not.toHaveBeenCalled()
    })
  })

  describe('replaceHolidays', () => {
    it('writes the whole set against the period it looked up, and answers it as submitted', () => {
      // The replace echoes the request's order, and this body is that echo; the read is the
      // operation that answers date order.
      const replaceForPeriod = vi.fn()
      const replace = replaceHolidays(periods(), { replaceForPeriod })

      expect(
        replace({
          id: PERIOD.id,
          holidays: [
            { date: '2025-12-05', name: 'Sinterklaas' },
            { date: '2025-12-02', name: 'Company day' }
          ]
        })
      ).toEqual([
        { date: '2025-12-05', name: 'Sinterklaas' },
        { date: '2025-12-02', name: 'Company day' }
      ])
      expect(replaceForPeriod).toHaveBeenCalledWith(PERIOD.id, [
        { date: '2025-12-05', name: 'Sinterklaas' },
        { date: '2025-12-02', name: 'Company day' }
      ])
    })

    it('accepts an empty set and clears the holidays', () => {
      const replaceForPeriod = vi.fn()

      expect(replaceHolidays(periods(), { replaceForPeriod })({ id: PERIOD.id, holidays: [] })).toEqual(
        []
      )
      expect(replaceForPeriod).toHaveBeenCalledWith(PERIOD.id, [])
    })

    it('refuses a date outside the period before anything is written', () => {
      const replaceForPeriod = vi.fn()
      const replace = replaceHolidays(periods(), { replaceForPeriod })

      expect(() =>
        replace({ id: PERIOD.id, holidays: [{ date: '2025-12-09', name: 'Too late' }] })
      ).toThrow('Holiday date must fall within the on-call period 2025-12-01 to 2025-12-08')
      expect(replaceForPeriod).not.toHaveBeenCalled()
    })

    it('refuses a repeated date before anything is written', () => {
      const replaceForPeriod = vi.fn()
      const replace = replaceHolidays(periods(), { replaceForPeriod })

      expect(() =>
        replace({
          id: PERIOD.id,
          holidays: [
            { date: '2025-12-03', name: 'Company day' },
            { date: '2025-12-03', name: 'The same day again' }
          ]
        })
      ).toThrow('Holiday already registered for this date')
      expect(replaceForPeriod).not.toHaveBeenCalled()
    })

    it('reports a missing period with its id, before looking at the dates', () => {
      const replaceForPeriod = vi.fn()

      expect(() =>
        replaceHolidays(periods(undefined), { replaceForPeriod })({
          id: 42,
          holidays: [{ date: '2025-12-02', name: 'Company day' }]
        })
      ).toThrow(new OnCallPeriodNotFoundError(42))
      expect(replaceForPeriod).not.toHaveBeenCalled()
    })
  })
})

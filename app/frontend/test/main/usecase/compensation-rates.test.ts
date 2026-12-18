import { describe, expect, it } from 'vitest'
import {
  CompensationRateNotFoundError,
  DuplicateCompensationRateError,
  InvalidCompensationRateError,
  ProtectedCompensationRateError
} from '../../../src/main/domain/errors'
import {
  createCompensationRate,
  deleteCompensationRate,
  updateCompensationRate,
  type RateRow
} from '../../../src/main/usecase/compensation-rate'

const NEW_RATE = {
  overtimeDayType: 'WEEKDAY',
  label: 'Weekday 22:30-22:45',
  timeFrom: '22:30',
  timeTo: '22:45',
  percentage: '62.5000'
} as const

const ALLOWANCE_ROW: RateRow = {
  id: 4,
  rateCategory: 'OVERTIME_ALLOWANCE',
  overtimeDayType: 'WEEKDAY',
  label: 'Weekday 00:00-01:00',
  timeFrom: '00:00:00',
  timeTo: '01:00:00',
  percentage: '50.0000'
}

const BASE_ROW: RateRow = {
  id: 1,
  rateCategory: 'ONCALL_WEEKDAY_SATURDAY',
  overtimeDayType: null,
  label: 'On-call Monday–Saturday',
  timeFrom: null,
  timeTo: null,
  percentage: '0.0000'
}

describe('the compensation-rate use cases', () => {
  describe('create', () => {
    it('turns the unique index’s refusal into the duplicate code, never a database error', () => {
      // The pre-check above sees an empty table; the insert is what the table refuses. That is the
      // race the guard exists for: without it the IPC registry could only answer INTERNAL.
      const create = createCompensationRate({
        findByCategoryAndOvertimeDayType: () => [],
        create: () => {
          throw new Error("UNIQUE constraint failed: index 'uq_compensation_rate'")
        }
      })

      expect(() => create(NEW_RATE)).toThrow(DuplicateCompensationRateError)
      expect(() => create(NEW_RATE)).toThrow(
        'An OVERTIME_ALLOWANCE rate already exists for overtimeDayType=WEEKDAY timeFrom=22:30 timeTo=22:45'
      )
    })

    it('lets any other failure through, because it is not the index saying so', () => {
      const failure = new Error('disk I/O error')
      const create = createCompensationRate({
        findByCategoryAndOvertimeDayType: () => [],
        create: () => {
          throw failure
        }
      })

      expect(() => create(NEW_RATE)).toThrow(failure)
    })
  })

  describe('update', () => {
    it('refuses a negative percentage before looking the row up, in the validator’s order', () => {
      let lookedUp = false
      const update = updateCompensationRate({
        findById: () => {
          lookedUp = true

          return undefined
        },
        update: () => false
      })

      expect(() =>
        update({ id: 9999, label: 'Nobody', percentage: '-1.0000' })
      ).toThrow(InvalidCompensationRateError)
      expect(lookedUp).toBe(false)
    })

    it('refuses a missing row with the id in the message', () => {
      const update = updateCompensationRate({
        findById: () => undefined,
        update: () => false
      })

      expect(() => update({ id: 9999, label: 'Nobody', percentage: '50.0000' })).toThrow(
        new CompensationRateNotFoundError('Rate not found: 9999')
      )
    })
  })

  describe('delete', () => {
    it('refuses the three base rates, even though they exist', () => {
      const deleted: number[] = []
      const remove = deleteCompensationRate({
        findById: (id) => (id === BASE_ROW.id ? BASE_ROW : undefined),
        deleteById: (id) => {
          deleted.push(id)

          return true
        }
      })

      expect(() => remove({ id: BASE_ROW.id })).toThrow(ProtectedCompensationRateError)
      expect(deleted).toEqual([])
    })

    it('deletes an allowance row', () => {
      const deleted: number[] = []
      const remove = deleteCompensationRate({
        findById: (id) => (id === ALLOWANCE_ROW.id ? ALLOWANCE_ROW : undefined),
        deleteById: (id) => {
          deleted.push(id)

          return true
        }
      })

      remove({ id: ALLOWANCE_ROW.id })

      expect(deleted).toEqual([ALLOWANCE_ROW.id])
    })

    it('refuses a row that is not there, the way the profile delete does', () => {
      const remove = deleteCompensationRate({
        findById: () => undefined,
        deleteById: () => false
      })

      expect(() => remove({ id: 9999 })).toThrow(
        new CompensationRateNotFoundError('Rate not found: 9999')
      )
    })
  })
})

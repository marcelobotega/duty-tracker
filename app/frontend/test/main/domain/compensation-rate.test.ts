import { describe, expect, it } from 'vitest'
import { AppError } from '../../../src/contract/result'
import { InvalidCompensationRateError } from '../../../src/main/domain/errors'
import {
  boundarySlot,
  duplicateRateError,
  isSameSlot,
  ratePercentage,
  storedSlot,
  validateRateInput,
  validateRatePercentage,
  type RateInput
} from '../../../src/main/domain/compensation-rate'

const VALID: RateInput = {
  overtimeDayType: 'WEEKDAY',
  label: 'Weekday 22:30-22:45',
  timeFrom: '22:30',
  timeTo: '22:45',
  percentage: '62.5'
}

/** The failure the rules raised, so a test can read its code, message and field. */
function refusal(run: () => unknown): AppError {
  try {
    run()
  } catch (error) {
    if (error instanceof AppError) {
      return error
    }

    throw error
  }

  throw new Error('the rule accepted a payload the validator refused')
}

describe('the compensation-rate rules', () => {
  it('answers a slot in the boundary’s minutes and a percentage at the column’s scale', () => {
    expect(validateRateInput(VALID)).toEqual({ ...VALID, percentage: '62.5000' })
  })

  it('refuses a missing overtimeDayType first, with the app message', () => {
    const error = refusal(() => validateRateInput({ ...VALID, overtimeDayType: null }))

    expect(error.code).toBe('INVALID_COMPENSATION_RATE')
    expect(error.message).toBe('overtimeDayType is required')
    expect(error.details).toEqual([
      { field: 'overtimeDayType', message: 'overtimeDayType is required' }
    ])
  })

  it('refuses a payload without both slot boundaries', () => {
    const error = refusal(() => validateRateInput({ ...VALID, timeTo: null }))

    // One rule for the pair: the message names both fields.
    expect(error.message).toBe('timeFrom and timeTo are required')
    expect(error.details).toEqual([
      { field: 'timeFrom', message: 'timeFrom and timeTo are required' }
    ])
  })

  it('rounds a percentage at NUMERIC(10,4), so a create answers the column’s value', () => {
    expect(ratePercentage('62.5')).toBe('62.5000')
    expect(ratePercentage('62.12345')).toBe('62.1235')
    expect(ratePercentage('0')).toBe('0.0000')
  })

  it('refuses a percentage the column could not hold, measured after rounding', () => {
    // NUMERIC(10,4) holds ten digits, so 999999.9999 fits and a million does not. the database refused
    // the wider value with a data exception the API answered as a 500; the rule is a field rule here.
    expect(ratePercentage('999999.9999')).toBe('999999.9999')

    const error = refusal(() => ratePercentage('999999.99995'))

    expect(error.message).toBe('percentage must be less than 1000000')
    expect(error.details).toEqual([
      { field: 'percentage', message: 'percentage must be less than 1000000' }
    ])
    expect(() => ratePercentage('1000000')).toThrow(InvalidCompensationRateError)
  })

  it('refuses a negative percentage, the update validator’s one field rule', () => {
    const error = refusal(() => validateRatePercentage('-0.0001'))

    expect(error.code).toBe('INVALID_COMPENSATION_RATE')
    expect(error.message).toBe('percentage must be >= 0')
    expect(error.details).toEqual([{ field: 'percentage', message: 'percentage must be >= 0' }])

    // Zero is allowed: the rule is strict about the boundary, not about a free slot.
    expect(validateRatePercentage('0.0000')).toBe('0.0000')
  })

  it('keeps one slot in two spellings: the column’s seconds and the boundary’s minutes', () => {
    expect(storedSlot('22:30')).toBe('22:30:00')
    expect(boundarySlot('22:30:00')).toBe('22:30')
  })

  it('compares slots as times, not as text', () => {
    const stored = { timeFrom: '18:00:00', timeTo: '19:00:00' }

    // The request's '18:00' and column's '18:00:00' represent the same time; a text comparison would
    // accept the duplicate and leave the unique index to refuse it.
    expect(isSameSlot(stored, '18:00', '19:00')).toBe(true)
    expect(isSameSlot(stored, '18:30', '19:00')).toBe(false)
    expect(isSameSlot({ timeFrom: null, timeTo: null }, '18:00', '19:00')).toBe(false)
  })

  it('writes the duplicate message the app exception carried', () => {
    expect(duplicateRateError('WEEKDAY', '18:00', '19:00').message).toBe(
      'An OVERTIME_ALLOWANCE rate already exists for overtimeDayType=WEEKDAY timeFrom=18:00 timeTo=19:00'
    )
    expect(duplicateRateError('WEEKDAY', '18:00', '19:00').code).toBe(
      'DUPLICATE_COMPENSATION_RATE'
    )
  })
})

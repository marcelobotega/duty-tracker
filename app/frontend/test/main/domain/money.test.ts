import Decimal from 'decimal.js'
import { describe, expect, it } from 'vitest'
import {
  HOURS_SCALE,
  InexactDecimalError,
  MONEY_SCALE,
  RATE_PERCENTAGE_SCALE,
  exactlyAtScale,
  formatDecimal,
  fromDouble,
  fromStoredDecimal,
  roundHours,
  roundMoney,
  roundRatePercentage
} from '../../../src/main/domain/money'

describe('money arithmetic', () => {
  it('reads a stored decimal at the scale the column holds, not as a float', () => {
    const percentage = fromStoredDecimal('0.06700')

    expect(percentage.equals(new Decimal('0.067'))).toBe(true)
    expect(formatDecimal(percentage, 5)).toBe('0.06700')
  })

  it('rounds money HALF_UP at scale 2, half away from zero', () => {
    expect(MONEY_SCALE).toBe(2)
    expect(formatDecimal(roundMoney(fromStoredDecimal('2.345')), 2)).toBe('2.35')
    expect(formatDecimal(roundMoney(fromStoredDecimal('2.344')), 2)).toBe('2.34')
    expect(formatDecimal(roundMoney(fromStoredDecimal('2.335')), 2)).toBe('2.34')
    expect(formatDecimal(roundMoney(fromStoredDecimal('-2.345')), 2)).toBe('-2.35')
    expect(formatDecimal(roundMoney(fromStoredDecimal('15')), 2)).toBe('15.00')
  })

  it('rounds hours HALF_UP at scale 4', () => {
    expect(HOURS_SCALE).toBe(4)
    expect(formatDecimal(roundHours(fromStoredDecimal('1.23445')), 4)).toBe('1.2345')
    expect(formatDecimal(roundHours(fromStoredDecimal('1.23444')), 4)).toBe('1.2344')
    expect(formatDecimal(roundHours(fromDouble(24 - 9 - 10 / 60)), 4)).toBe('14.8333')
  })

  it('rounds a rate percentage HALF_UP at scale 4, its own column’s scale', () => {
    // `compensation_rate.percentage` is NUMERIC(10,4), one digit shorter than the profile's standby
    // percentages: a value written to it came back with four decimals, not five.
    expect(RATE_PERCENTAGE_SCALE).toBe(4)
    expect(formatDecimal(roundRatePercentage(fromStoredDecimal('62.5')), 4)).toBe('62.5000')
    expect(formatDecimal(roundRatePercentage(fromStoredDecimal('62.12345')), 4)).toBe('62.1235')
    expect(formatDecimal(roundRatePercentage(fromStoredDecimal('62.12344')), 4)).toBe('62.1234')
    expect(formatDecimal(roundRatePercentage(fromStoredDecimal('100')), 4)).toBe('100.0000')
  })

  describe('fromDouble converts by the shortest round-tripping string', () => {
    it('takes the shortest string that round-trips, as String(number) does', () => {
      expect(fromDouble(7).toString()).toBe('7')
      expect(fromDouble(9.5).toString()).toBe('9.5')
      expect(fromDouble(14.833333333333334).toString()).toBe('14.833333333333334')
    })

    it('keeps the binary error of a value that is not exactly representable', () => {
      // The standby path does this to itself: minute / 60.0 is a repeating fraction in binary.
      const raw = 24 - 9 - 10 / 60

      expect(String(raw)).toBe('14.833333333333334')
      expect(fromDouble(raw).equals(new Decimal('14.833333333333334'))).toBe(true)
      expect(formatDecimal(roundHours(fromDouble(raw)), 4)).toBe('14.8333')
    })

    it('does not let binary noise reach the stored text', () => {
      const noisy = 0.1 + 0.2

      expect(String(noisy)).toBe('0.30000000000000004')
      expect(formatDecimal(roundHours(fromDouble(noisy)), 4)).toBe('0.3000')
    })
  })

  describe('exactlyAtScale mirrors RoundingMode.UNNECESSARY', () => {
    it('accepts a value that already fits the scale', () => {
      expect(formatDecimal(exactlyAtScale(new Decimal('2'), 4), 4)).toBe('2.0000')
      expect(formatDecimal(exactlyAtScale(new Decimal('1.5'), 4), 4)).toBe('1.5000')
      expect(formatDecimal(exactlyAtScale(new Decimal('1.5000'), 4), 4)).toBe('1.5000')
    })

    it('throws where app threw, instead of rounding', () => {
      expect(() => exactlyAtScale(new Decimal('1.5'), 0)).toThrow(InexactDecimalError)
      expect(() => exactlyAtScale(new Decimal('0.30000000000000004'), 4)).toThrow(
        InexactDecimalError
      )
    })

    it('names the value and the scale that could not hold it', () => {
      const thrown = captureError(() => exactlyAtScale(new Decimal('0.30000000000000004'), 4))

      expect(thrown).toBeInstanceOf(InexactDecimalError)
      expect((thrown as InexactDecimalError).value).toBe('0.30000000000000004')
      expect((thrown as InexactDecimalError).scale).toBe(4)
      expect((thrown as InexactDecimalError).message).toBe(
        'rounding necessary: 0.30000000000000004 does not fit 4 decimal places'
      )
    })
  })
})

function captureError(work: () => unknown): unknown {
  try {
    work()
  } catch (error) {
    return error
  }

  throw new Error('expected the work to throw')
}

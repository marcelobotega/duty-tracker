import Decimal from 'decimal.js'
import { describe, expect, it } from 'vitest'
import { formatDecimal, HOURS_SCALE } from '../../../src/main/domain/money'
import { claimableOvertimeHours } from '../../../src/main/domain/overtime-hours'

describe('claimable overtime hours', () => {
  // `overtime-rounds-up-to-whole-hours`: a 1h15m segment claims 2 hours, and the stored four
  // decimals stay intact.
  it.each([
    [0, '1.0000'],
    [1, '1.0000'],
    [59, '1.0000'],
    [60, '1.0000'],
    [61, '2.0000'],
    [75, '2.0000'],
    [120, '2.0000'],
    [121, '3.0000']
  ])('claims %i minutes as %s, at least one hour and rounded up', (minutes, expected) => {
    expect(formatDecimal(claimableOvertimeHours(minutes), HOURS_SCALE)).toBe(expected)
  })

  it('returns the value the exactness assertion approved, never a rounded one', () => {
    const hours = claimableOvertimeHours(75)

    expect(hours.equals(new Decimal(2))).toBe(true)
  })
})

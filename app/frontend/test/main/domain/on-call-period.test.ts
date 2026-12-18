import { describe, expect, it } from 'vitest'
import { InvalidOnCallPeriodError } from '../../../src/main/domain/errors'
import { parseLocalDateTime } from '../../../src/main/domain/local-date-time'
import { hoursBetween, validateOnCallPeriod } from '../../../src/main/domain/on-call-period'

const at = parseLocalDateTime

describe('the on-call period length', () => {
  it('counts civil hours, so the March night is not an hour short', () => {
    // Amsterdam skips 02:00–03:00 on 2026-03-29. Period length uses civil hours, so a period that
    // walks that day is still 24 hours long.
    expect(hoursBetween(at('2026-03-28T00:00'), at('2026-03-29T00:00'))).toBe(24)
  })

  it('counts civil hours, so the October night is not an hour long', () => {
    expect(hoursBetween(at('2026-10-25T00:00'), at('2026-10-26T00:00'))).toBe(24)
  })

  it('truncates whole hours rather than rounding', () => {
    // 3,599 seconds is 0 whole hours and 3,600 is 1: rounding either way would move the boundary of
    // "at least 1 hour" by half an hour.
    expect(hoursBetween(at('2025-12-01T14:00'), at('2025-12-01T14:59'))).toBe(0)
    expect(hoursBetween(at('2025-12-01T14:00'), at('2025-12-01T15:00'))).toBe(1)
    expect(hoursBetween(at('2025-12-01T14:00'), at('2025-12-02T15:30'))).toBe(25)
  })
})

describe('validateOnCallPeriod', () => {
  it('accepts a period of exactly one hour', () => {
    expect(() => validateOnCallPeriod(at('2025-12-01T14:00'), at('2025-12-01T15:00'))).not.toThrow()
  })

  it('refuses a period that ends where it starts, with the ordering message', () => {
    expect(() => validateOnCallPeriod(at('2025-12-01T14:00'), at('2025-12-01T14:00'))).toThrow(
      new InvalidOnCallPeriodError('endDateTime must be after startDateTime')
    )
  })

  it('refuses a period that ends before it starts, before the length rule can answer', () => {
    // Both rules would fire; the ordering check answers first, as the message confirms.
    expect(() => validateOnCallPeriod(at('2025-12-01T14:00'), at('2025-12-01T13:00'))).toThrow(
      /endDateTime must be after startDateTime/
    )
  })

  it('refuses a period 59 minutes long with the length message', () => {
    expect(() => validateOnCallPeriod(at('2025-12-01T14:00'), at('2025-12-01T14:59'))).toThrow(
      new InvalidOnCallPeriodError('Period must be at least 1 hour')
    )
  })
})

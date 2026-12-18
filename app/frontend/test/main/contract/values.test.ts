import { describe, expect, it } from 'vitest'
import {
  apiTimestamp,
  localDateString,
  wallClockTimestamp
} from '../../../src/contract/values'

/**
 * The schemas refuse a value the calendar does not have, not just one whose punctuation is wrong:
 * `2026-02-30` reaches a parser that can only throw, and the boundary would report that as
 * `INTERNAL` with no field to point at.
 */
const accepted = (schema: { safeParse: (value: string) => { success: boolean } }, value: string) =>
  schema.safeParse(value).success

describe('wallClockTimestamp', () => {
  it('accepts the store’s minute form', () => {
    expect(accepted(wallClockTimestamp, '2025-12-01T14:00')).toBe(true)
    expect(accepted(wallClockTimestamp, '2025-12-01T00:00')).toBe(true)
    expect(accepted(wallClockTimestamp, '2025-12-01T23:59')).toBe(true)
  })

  it('refuses a day the calendar does not have, leap years included', () => {
    expect(accepted(wallClockTimestamp, '2026-02-29T10:00')).toBe(false)
    expect(accepted(wallClockTimestamp, '2026-02-30T10:00')).toBe(false)
    expect(accepted(wallClockTimestamp, '2025-04-31T10:00')).toBe(false)
    expect(accepted(wallClockTimestamp, '2025-13-01T10:00')).toBe(false)
    expect(accepted(wallClockTimestamp, '2025-00-10T10:00')).toBe(false)
    expect(accepted(wallClockTimestamp, '2025-12-00T10:00')).toBe(false)
  })

  it('accepts 29 February only in a leap year, and 1900 was not one', () => {
    expect(accepted(wallClockTimestamp, '2028-02-29T10:00')).toBe(true)
    expect(accepted(wallClockTimestamp, '2000-02-29T10:00')).toBe(true)
    expect(accepted(wallClockTimestamp, '1900-02-29T10:00')).toBe(false)
  })

  it('refuses a time of day the clock does not show', () => {
    expect(accepted(wallClockTimestamp, '2025-12-01T24:00')).toBe(false)
    expect(accepted(wallClockTimestamp, '2025-12-01T25:00')).toBe(false)
    expect(accepted(wallClockTimestamp, '2025-12-01T12:60')).toBe(false)
  })
})

describe('localDateString', () => {
  it('accepts a real day and refuses an impossible one', () => {
    expect(accepted(localDateString, '2025-12-02')).toBe(true)
    expect(accepted(localDateString, '2026-02-30')).toBe(false)
    expect(accepted(localDateString, '2026-02-29')).toBe(false)
  })
})

describe('apiTimestamp', () => {
  it('accepts a timestamp with seconds, and a fraction a stored value kept', () => {
    expect(accepted(apiTimestamp, '2025-12-01T14:00:00')).toBe(true)
    expect(accepted(apiTimestamp, '2026-12-01T15:36:37.527185')).toBe(true)
  })

  it('refuses an imprecise or impossible value', () => {
    expect(accepted(apiTimestamp, '2025-12-01T14:00')).toBe(false)
    expect(accepted(apiTimestamp, '2026-02-30T10:00:00')).toBe(false)
    expect(accepted(apiTimestamp, '2025-12-01T25:00:00')).toBe(false)
  })
})

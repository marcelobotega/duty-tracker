import { describe, expect, it } from 'vitest'
import {
  formatApiTimestamp,
  formatApiTimestampOf
} from '../../../src/main/domain/api-timestamp'
import { parseLocalDateTime } from '../../../src/main/domain/local-date-time'

describe('formatApiTimestamp', () => {
  it('writes the seconds the wire format carries, from a stored value that has none', () => {
    // The store keeps '2025-12-15T14:00' (`clock.ts`); the wire answers '2025-12-15T14:00:00', and a
    // golden fixture compares that text.
    expect(formatApiTimestamp('2025-12-15T14:00')).toBe('2025-12-15T14:00:00')
  })

  it('keeps a second and a fraction the stored value already had', () => {
    // A stored row keeps its sub-minute part; nothing here rounds it away.
    expect(formatApiTimestamp('2026-12-01T15:36:37')).toBe('2026-12-01T15:36:37')
    expect(formatApiTimestamp('2026-12-01T15:36:37.527185')).toBe('2026-12-01T15:36:37.527185')
  })

  it('formats a value that was never stored, which is the calendar preview', () => {
    expect(formatApiTimestampOf(parseLocalDateTime('2026-01-10T09:00'))).toBe(
      '2026-01-10T09:00:00'
    )
    expect(formatApiTimestampOf(parseLocalDateTime('2026-01-10T09:00:45'))).toBe(
      '2026-01-10T09:00:45'
    )
  })
})

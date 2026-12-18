import { describe, expect, it } from 'vitest'
import {
  addDays,
  compareLocalDates,
  dayOfWeek,
  daysBetween,
  formatLocalDate,
  isLeapYear,
  localDate,
  parseLocalDate
} from '../../../src/main/domain/local-date'
import {
  compareLocalDateTimes,
  formatLocalDateTime,
  isSameLocalDateTime,
  parseLocalDateTime
} from '../../../src/main/domain/local-date-time'
import {
  compareLocalTimes,
  formatLocalTime,
  hoursAsDouble,
  minutesOfDay,
  parseLocalTime
} from '../../../src/main/domain/local-time'

describe('local dates', () => {
  it('round-trips the stored text', () => {
    expect(formatLocalDate(parseLocalDate('2026-12-01'))).toBe('2026-12-01')
    expect(formatLocalDate(localDate(999, 1, 2))).toBe('0999-01-02')
  })

  it('keeps the day the calendar has, instead of rolling an impossible date over', () => {
    expect(() => parseLocalDate('2026-02-30')).toThrow(RangeError)
    expect(() => parseLocalDate('2026-13-01')).toThrow(RangeError)
    expect(() => parseLocalDate('2026-1-01')).toThrow(RangeError)
    expect(() => parseLocalDate('01-01-2026')).toThrow(RangeError)
    expect(() => localDate(2026, 2, 29)).toThrow(RangeError)
  })

  it.each([
    ['2026-01-01', 1, '2026-01-02'],
    ['2026-02-28', 1, '2026-03-01'],
    ['2028-02-28', 1, '2028-02-29'],
    ['2026-03-28', 1, '2026-03-29'],
    ['2026-03-29', 1, '2026-03-30'],
    ['2026-10-24', 1, '2026-10-25'],
    ['2026-10-25', 1, '2026-10-26'],
    ['2026-12-31', 1, '2027-01-01'],
    ['2026-12-01', -1, '2026-11-30'],
    ['2026-01-01', -1, '2025-12-31'],
    ['2026-01-05', 7, '2026-01-12']
  ])('adds days to %s: %i gives %s, daylight saving or not', (day, days, expected) => {
    expect(formatLocalDate(addDays(parseLocalDate(day), days))).toBe(expected)
  })

  it('counts whole calendar days, including the 23- and 25-hour ones', () => {
    expect(daysBetween(parseLocalDate('2026-03-28'), parseLocalDate('2026-03-30'))).toBe(2)
    expect(daysBetween(parseLocalDate('2026-10-24'), parseLocalDate('2026-10-26'))).toBe(2)
    expect(daysBetween(parseLocalDate('2026-01-01'), parseLocalDate('2027-01-01'))).toBe(365)
    expect(daysBetween(parseLocalDate('2028-01-01'), parseLocalDate('2029-01-01'))).toBe(366)
  })

  it.each([
    ['1970-01-01', 'THURSDAY'],
    ['2000-01-01', 'SATURDAY'],
    ['2025-12-01', 'MONDAY'],
    ['2026-03-29', 'SUNDAY'],
    ['2026-10-25', 'SUNDAY'],
    ['2026-12-31', 'THURSDAY']
  ])('names the weekday of %s as %s', (day, expected) => {
    expect(dayOfWeek(parseLocalDate(day))).toBe(expected)
  })

  it('orders calendar dates chronologically', () => {
    const earlier = parseLocalDate('2026-03-28')
    const later = parseLocalDate('2026-03-29')

    expect(compareLocalDates(earlier, later)).toBeLessThan(0)
    expect(compareLocalDates(later, earlier)).toBeGreaterThan(0)
    expect(compareLocalDates(later, parseLocalDate('2026-03-29'))).toBe(0)
  })

  it('knows the leap-year rule the app calendar uses', () => {
    expect([2026, 2028, 2000, 1900].map(isLeapYear)).toEqual([false, true, true, false])
  })
})

describe('local times', () => {
  it('round-trips the stored text, seconds and all', () => {
    expect(formatLocalTime(parseLocalTime('09:00:00'), { withSeconds: true })).toBe('09:00:00')
    expect(formatLocalTime(parseLocalTime('09:00'))).toBe('09:00')
    expect(formatLocalTime(parseLocalTime('09:00:37.527185'))).toBe('09:00:37.527185')
    expect(formatLocalTime(parseLocalTime('09:00:00'), { withSeconds: true })).not.toBe('09:00')
  })

  it('rejects a time of day that does not exist', () => {
    expect(() => parseLocalTime('24:00')).toThrow(RangeError)
    expect(() => parseLocalTime('09:60')).toThrow(RangeError)
    expect(() => parseLocalTime('9:00')).toThrow(RangeError)
    expect(() => parseLocalTime('09:00:00.1234567890')).toThrow(RangeError)
  })

  it('keeps the app helpers the standby calculation depends on', () => {
    expect(minutesOfDay(parseLocalTime('17:20:00'))).toBe(17 * 60 + 20)
    expect(hoursAsDouble(parseLocalTime('09:00:00'))).toBe(9)
    expect(hoursAsDouble(parseLocalTime('09:30:00'))).toBe(9.5)
    // `hour + minute / 60.0`, the exact double app produced.
    expect(hoursAsDouble(parseLocalTime('17:20:00'))).toBe(17 + 20 / 60)
  })

  it('compares fractional seconds by value, at the nanosecond precision app compares them', () => {
    expect(compareLocalTimes(parseLocalTime('09:00:00.5'), parseLocalTime('09:00:00.50'))).toBe(0)
    expect(compareLocalTimes(parseLocalTime('09:00:00'), parseLocalTime('09:00:00.0'))).toBe(0)
    expect(compareLocalTimes(parseLocalTime('09:00:00.500'), parseLocalTime('09:00:00.5'))).toBe(0)
    expect(
      compareLocalTimes(parseLocalTime('09:00:00.5'), parseLocalTime('09:00:00.51'))
    ).toBeLessThan(0)
    expect(
      compareLocalTimes(parseLocalTime('09:00:00.51'), parseLocalTime('09:00:00.5'))
    ).toBeGreaterThan(0)
  })

  it('keeps each fraction as written, so comparing by value never rewrites the stored text', () => {
    expect(formatLocalTime(parseLocalTime('09:00:00.5'))).toBe('09:00:00.5')
    expect(formatLocalTime(parseLocalTime('09:00:00.50'))).toBe('09:00:00.50')
  })
})

describe('local date-times', () => {
  it.each([
    '1970-01-01T00:00',
    '2026-12-01T15:36',
    '2026-12-01T15:36:37',
    '2026-12-01T15:36:37.527185'
  ])('round-trips %s exactly, sub-minute part included', (text) => {
    expect(formatLocalDateTime(parseLocalDateTime(text))).toBe(text)
  })

  it('rejects a date-time that is not the stored form', () => {
    expect(() => parseLocalDateTime('2026-12-01 15:36')).toThrow(RangeError)
    expect(() => parseLocalDateTime('2026-12-01')).toThrow(RangeError)
    expect(() => parseLocalDateTime('2026-02-30T10:00')).toThrow(RangeError)
    expect(() => parseLocalDateTime('2026-12-01T24:00')).toThrow(RangeError)
  })

  it('compares wall-clock values, so the repeated October hour compares equal to itself', () => {
    const first = parseLocalDateTime('2026-10-25T02:30')
    const second = parseLocalDateTime('2026-10-25T02:30')

    expect(compareLocalDateTimes(first, second)).toBe(0)
    expect(compareLocalDateTimes(first, parseLocalDateTime('2026-10-25T02:31'))).toBeLessThan(0)
    expect(
      compareLocalDateTimes(parseLocalDateTime('2026-10-25T02:30'), parseLocalDateTime('2026-12-01T00:00'))
    ).toBeLessThan(0)
  })

  it('treats one value written with two precisions as the same date-time', () => {
    expect(
      isSameLocalDateTime(
        parseLocalDateTime('2026-12-01T15:36:37.5'),
        parseLocalDateTime('2026-12-01T15:36:37.50')
      )
    ).toBe(true)
    expect(
      isSameLocalDateTime(
        parseLocalDateTime('2026-12-01T15:36:00'),
        parseLocalDateTime('2026-12-01T15:36:00.0')
      )
    ).toBe(true)
  })
})

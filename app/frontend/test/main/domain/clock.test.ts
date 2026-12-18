import { describe, expect, it } from 'vitest'
import {
  BUSINESS_ZONE,
  businessWallClock,
  businessWallClockWithSeconds,
  fixedClock,
  systemClock
} from '../../../src/main/domain/clock'
import { formatLocalDate } from '../../../src/main/domain/local-date'
import { formatLocalDateTime } from '../../../src/main/domain/local-date-time'
import { formatLocalTime } from '../../../src/main/domain/local-time'

describe('the business clock', () => {
  it('is fixed to Europe/Amsterdam', () => {
    expect(BUSINESS_ZONE).toBe('Europe/Amsterdam')
    expect(formatLocalDateTime(businessWallClock(new Date('2026-07-01T12:00:00Z')))).toBe(
      '2026-07-01T14:00'
    )
  })

  it('adds the seconds an ICS occurrence carries, which the store does not keep', () => {
    const value = businessWallClockWithSeconds(new Date('2026-07-01T12:34:56Z'))

    expect(formatLocalDate(value.date)).toBe('2026-07-01')
    expect(formatLocalTime(value.time, { withSeconds: true })).toBe('14:34:56')
  })

  it('skips the hour Amsterdam does not have in March', () => {
    const clock = fixedClock('2026-03-29T01:30:00Z')

    expect(formatLocalDateTime(clock.now())).toBe('2026-03-29T03:30')
    expect(formatLocalDate(clock.today())).toBe('2026-03-29')
  })

  it('answers with the same wall clock twice for the hour Amsterdam repeats in October', () => {
    const firstPass = fixedClock('2026-10-25T00:30:00Z')
    const secondPass = fixedClock('2026-10-25T01:30:00Z')

    expect(formatLocalDateTime(firstPass.now())).toBe('2026-10-25T02:30')
    expect(formatLocalDateTime(secondPass.now())).toBe('2026-10-25T02:30')
    expect(firstPass.nowInstant().getTime()).not.toBe(secondPass.nowInstant().getTime())
  })

  it('rolls the date over at Amsterdam midnight, not at UTC midnight', () => {
    const clock = fixedClock('2026-12-31T23:30:00Z')

    expect(formatLocalDate(clock.today())).toBe('2027-01-01')
    expect(formatLocalDateTime(clock.now())).toBe('2027-01-01T00:30')
  })

  it('answers the store format: whole minutes, no seconds', () => {
    const { time } = fixedClock('2026-12-01T15:36:37.527Z').now()

    expect(time.second).toBe(0)
    expect(time.fraction).toBe('')
  })

  it('freezes one instant for every call', () => {
    const clock = fixedClock('2026-12-01T15:36:00Z')
    const first = clock.nowInstant()

    first.setUTCFullYear(1999)

    expect(clock.nowInstant().getTime()).toBe(Date.parse('2026-12-01T15:36:00Z'))
  })

  it('rejects an instant it cannot read', () => {
    expect(() => fixedClock('not a date')).toThrow(RangeError)
  })

  it('reads the machine clock when nothing is injected', () => {
    const clock = systemClock()
    const before = Date.now()
    const instant = clock.nowInstant()

    expect(instant.getTime()).toBeGreaterThanOrEqual(before)
    expect(formatLocalDate(clock.today())).toBe(formatLocalDate(clock.now().date))
    // Sanity check the shape rather than the value: this test runs at whatever time it runs.
    expect(formatLocalDateTime(clock.now())).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/)
  })
})

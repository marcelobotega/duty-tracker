import { describe, expect, it } from 'vitest'
import { fixedClock } from '../../../src/main/domain/clock'
import {
  currentOnCall,
  type CurrentOnCall,
  type PeriodLister,
  type PeriodRow
} from '../../../src/main/usecase/on-call-period'

/** `NOW` is 7 January 2026, 09:00 Amsterdam; the rows are stored at minute precision. */
const NOW = fixedClock('2026-01-07T08:00:00Z')

function period(id: number, startDateTime: string, endDateTime: string): PeriodRow {
  return { id, startDateTime, endDateTime, createdAt: '2026-01-01T10:00' }
}

function reading(rows: readonly PeriodRow[]): () => CurrentOnCall {
  const periods: PeriodLister = { findAll: () => [...rows] }

  return currentOnCall(periods, NOW)
}

describe('currentOnCall', () => {
  it('answers the period the clock is inside, with its status active', () => {
    const rows = [
      period(1, '2025-12-29T14:00', '2026-01-05T14:00'),
      period(2, '2026-01-05T14:00', '2026-01-12T14:00'),
      period(3, '2026-01-12T14:00', '2026-01-19T14:00')
    ]

    expect(reading(rows)()).toEqual({ status: 'active', period: rows[1] })
  })

  it('answers the next handover as scheduled when nothing is in progress', () => {
    const next = period(3, '2026-01-12T14:00', '2026-01-19T14:00')

    expect(reading([next])()).toEqual({ status: 'scheduled', period: next })
  })

  it('picks the earliest of several future periods, not the order the store returned', () => {
    const later = period(4, '2026-01-19T14:00', '2026-01-26T14:00')
    const sooner = period(3, '2026-01-12T14:00', '2026-01-19T14:00')

    expect(reading([later, sooner])().period?.id).toBe(3)
  })

  it('treats the handover minute as the next period, the end being exclusive', () => {
    const ending = period(2, '2026-01-05T14:00', '2026-01-07T09:00')
    const starting = period(3, '2026-01-07T09:00', '2026-01-12T14:00')

    expect(reading([ending, starting])()).toEqual({ status: 'active', period: starting })
  })

  it('answers none when the store holds only past periods', () => {
    const past = period(1, '2025-12-29T14:00', '2026-01-05T14:00')

    expect(reading([past])()).toEqual({ status: 'none', period: null })
  })
})

import { describe, expect, it } from 'vitest'
import { fixedClock } from '../../../src/main/domain/clock'
import { completeSetup, resetSetup, setupStatus } from '../../../src/main/usecase/setup'

/**
 * The first-run rule (#504) as the three use cases answer it: what the wizard is due, what finishing
 * it records, and what a reset takes back. The store is a fake here because the rule is not about
 * SQL — `store/setup.test.ts` and `state.test.ts` prove that side.
 */
class FakeStore {
  completedAt: string | null = null

  seeded = true

  reset = false

  read(): { completedAt: string | null } {
    return { completedAt: this.completedAt }
  }

  complete(completedAt: string): void {
    this.completedAt = completedAt
  }

  holdsOnlySeed(): boolean {
    return this.seeded
  }

  resetToSeed(): void {
    this.reset = true
    this.completedAt = null
    this.seeded = true
  }
}

describe('the first-run rule', () => {
  it('is due on a store that holds nothing but the migrations’ seed', () => {
    const store = new FakeStore()

    expect(setupStatus(store, store)()).toEqual({ completed: false, completedAt: null })
  })

  it('is due no longer once a minute is recorded, and says which', () => {
    const store = new FakeStore()

    store.completedAt = '2026-01-05T14:00'

    expect(setupStatus(store, store)()).toEqual({
      completed: true,
      completedAt: '2026-01-05T14:00'
    })
  })

  it('does not ask an app that already holds history to set itself up again', () => {
    // The store predates this screen: it has no record, and its rows are the proof the app was used.
    // Showing the wizard there would be a first-run flow on someone's fourth month.
    const store = new FakeStore()

    store.seeded = false

    expect(setupStatus(store, store)()).toEqual({ completed: true, completedAt: null })
  })

  it('records the business clock’s minute, not the machine’s', () => {
    const store = new FakeStore()

    // 13:00Z is 14:00 in Amsterdam, the minute every row this app writes is stamped with.
    const status = completeSetup(store, fixedClock('2026-01-05T13:00:00Z'), store)()

    expect(store.completedAt).toBe('2026-01-05T14:00')
    expect(status).toEqual({ completed: true, completedAt: '2026-01-05T14:00' })
  })

  it('takes the record back when the store is reset, so the wizard is due again', () => {
    const store = new FakeStore()

    store.completedAt = '2026-01-05T14:00'
    store.seeded = false

    expect(resetSetup(store, store)()).toEqual({ completed: false, completedAt: null })
    expect(store.reset).toBe(true)
  })
})

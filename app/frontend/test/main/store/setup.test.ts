import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Store } from '../../../src/main/store'
import { TempStore } from './temp-store'

/** A store that has been through the wizard once, and one that has been used since. */
describe('the setup repository', () => {
  let temp: TempStore
  let store: Store

  beforeEach(() => {
    temp = new TempStore()
    store = temp.open()
  })

  afterEach(() => {
    temp.dispose()
  })

  it('records nothing on a store the migrations just seeded', () => {
    expect(store.setup.read()).toEqual({ completedAt: null })
  })

  it('keeps the minute the first run was completed, across a reopen', () => {
    store.setup.complete('2026-01-05T14:00')

    temp.close()
    store = temp.open()

    expect(store.setup.read()).toEqual({ completedAt: '2026-01-05T14:00' })
  })

  it('rewrites the record when a later run completes it again', () => {
    // The reset path clears the record and the wizard writes it again; a second INSERT would fail on
    // the primary key instead of answering the newest minute.
    store.setup.complete('2026-01-05T14:00')
    store.setup.complete('2026-02-01T09:30')

    expect(store.setup.read()).toEqual({ completedAt: '2026-02-01T09:30' })
  })

  it('forgets the record when the store is reset to its first-run state', () => {
    store.setup.complete('2026-01-05T14:00')
    store.periods.create({
      startDateTime: '2026-01-05T14:00',
      endDateTime: '2026-01-12T14:00',
      createdAt: '2026-01-01T10:00'
    })

    store.state.resetToSeed()

    // A freshly migrated store has no recorded settings either, so the wizard is due again.
    expect(store.setup.read()).toEqual({ completedAt: null })
    expect(store.state.holdsOnlySeed()).toBe(true)
  })
})

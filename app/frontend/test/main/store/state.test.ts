import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Store } from '../../../src/main/store'
import { TempStore } from './temp-store'

describe('the seed-only check', () => {
  let temp: TempStore
  let store: Store

  beforeEach(() => {
    temp = new TempStore()
    store = temp.open()
  })

  afterEach(() => {
    temp.dispose()
  })

  it('calls a freshly migrated store seed-only, and every row the user writes ends that', () => {
    expect(store.state.holdsOnlySeed()).toBe(true)

    store.periods.create({
      startDateTime: '2026-11-30T14:00',
      endDateTime: '2026-12-07T14:00',
      createdAt: '2026-12-01T15:36:57'
    })

    expect(store.state.holdsOnlySeed()).toBe(false)
  })

  it('treats an edited seed row as data the user wrote', () => {
    // A count or a "has any row" check would call this store empty; the comparison with the migrations
    // does not, which is the point of comparing instead of counting.
    expect(store.state.holdsOnlySeed()).toBe(true)

    store.rates.update(4, { label: 'Weekday 00:00-01:00', percentage: '60.0000' })

    expect(store.state.holdsOnlySeed()).toBe(false)
  })

  it('puts back exactly what the migrations left, which is the first-run state', () => {
    store.periods.create({
      startDateTime: '2026-11-30T14:00',
      endDateTime: '2026-12-07T14:00',
      createdAt: '2026-12-01T15:36:57'
    })

    store.state.resetToSeed()

    // The reference rows the seed writes, not the state that was there a moment ago.
    expect(store.state.holdsOnlySeed()).toBe(true)
    expect(store.profile.find()?.workingDays).toBe('FRIDAY,MONDAY,THURSDAY,TUESDAY,WEDNESDAY')
    expect(store.profile.find()?.hourlyRate).toBe('1.00')
    expect(store.rates.count()).toBe(75)
    expect(store.periods.count()).toBe(0)
  })

  it('empties a table a later migration added, without being told about it', () => {
    // `app_setting` is the first of them (#504). A reset reaches every table, so a migration that adds
    // one does not also have to be remembered here.
    store.database.exec('CREATE TABLE later_migration (id INTEGER PRIMARY KEY, value TEXT NOT NULL)')
    store.database.run('INSERT INTO later_migration (value) VALUES (?)', 'written by the user')

    store.state.resetToSeed()

    expect(store.database.all('SELECT * FROM later_migration')).toEqual([])
  })
})

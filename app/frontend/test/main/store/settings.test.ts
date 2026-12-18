import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Store } from '../../../src/main/store'
import { TempStore } from './temp-store'

describe('the settings repository', () => {
  let temp: TempStore
  let store: Store

  beforeEach(() => {
    temp = new TempStore()
    store = temp.open()
  })

  afterEach(() => {
    temp.dispose()
  })

  it('answers system for a store that has never recorded a preference', () => {
    expect(store.settings.readTheme()).toBe('system')
  })

  it('stores the preference as text and reads it back across a reopen', () => {
    store.settings.writeTheme('dark')

    temp.close()
    store = temp.open()

    expect(store.settings.readTheme()).toBe('dark')
    expect(
      store.database.get<{ value: string }>(
        "SELECT value FROM app_setting WHERE key = 'theme_preference'"
      )
    ).toEqual({ value: 'dark' })
  })

  it('replaces an earlier preference rather than colliding on the key', () => {
    store.settings.writeTheme('dark')
    store.settings.writeTheme('light')

    expect(store.settings.readTheme()).toBe('light')
  })

  it('keeps system as system, never the scheme it currently resolves to', () => {
    store.settings.writeTheme('dark')
    store.settings.writeTheme('system')

    expect(store.settings.readTheme()).toBe('system')
  })

  it('forgets the preference when the store is reset to its first-run state', () => {
    store.settings.writeTheme('dark')

    store.state.resetToSeed()

    expect(store.settings.readTheme()).toBe('system')
  })

  it('answers automatic updates on for a store that has never recorded the switch', () => {
    expect(store.settings.readAutoUpdate()).toBe(true)
  })

  it('stores the automatic-updates switch as text and reads it back across a reopen', () => {
    store.settings.writeAutoUpdate(false)

    temp.close()
    store = temp.open()

    expect(store.settings.readAutoUpdate()).toBe(false)
    expect(
      store.database.get<{ value: string }>(
        "SELECT value FROM app_setting WHERE key = 'automatic_updates'"
      )
    ).toEqual({ value: 'false' })

    store.settings.writeAutoUpdate(true)

    expect(store.settings.readAutoUpdate()).toBe(true)
  })

  it('answers the default for switch text this build does not know', () => {
    store.database.run(
      "INSERT INTO app_setting (key, value) VALUES ('automatic_updates', 'sometimes')"
    )

    expect(store.settings.readAutoUpdate()).toBe(true)
  })

  it('answers the default for text this build does not know', () => {
    store.database.run(
      "INSERT INTO app_setting (key, value) VALUES ('theme_preference', 'sepia')"
    )

    expect(store.settings.readTheme()).toBe('system')
  })
})

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fixedClock } from '../../../src/main/domain/clock'
import { registerOperations } from '../../../src/main/ipc'
import { createHandlers } from '../../../src/main/ipc/handlers'
import type { ThemePreference } from '../../../src/contract/theme'
import type { Store } from '../../../src/main/store'
import { unavailableCalendarFeed } from '../support/calendar-feed'
import { TempStore } from '../store/temp-store'
import { FakeRegistrar } from './fake-registrar'

const SYSTEM = { ok: true, data: { preference: 'system' } }
const DARK = { ok: true, data: { preference: 'dark' } }
const LIGHT = { ok: true, data: { preference: 'light' } }

describe('the theme operations', () => {
  let temp: TempStore
  let store: Store
  let registrar: FakeRegistrar
  let applyTheme: ReturnType<typeof vi.fn<(preference: ThemePreference) => void>>

  const invoke = (channel: string, payload?: unknown) => registrar.invoke(channel, payload)

  beforeEach(() => {
    temp = new TempStore()
    store = temp.open()
    registrar = new FakeRegistrar()
    applyTheme = vi.fn()

    registerOperations(
      registrar,
      createHandlers(
        store,
        fixedClock('2026-01-05T13:00:00Z'),
        unavailableCalendarFeed,
        applyTheme
      )
    )
  })

  afterEach(() => {
    temp.dispose()
  })

  it('answers system for a store the migrations just seeded', async () => {
    await expect(invoke('theme:get')).resolves.toEqual(SYSTEM)
    expect(applyTheme).not.toHaveBeenCalled()
  })

  it('writes the preference and applies it to nativeTheme in the same turn', async () => {
    await expect(invoke('theme:set', { preference: 'dark' })).resolves.toEqual(DARK)

    expect(store.settings.readTheme()).toBe('dark')
    expect(applyTheme).toHaveBeenCalledExactlyOnceWith('dark')
    await expect(invoke('theme:get')).resolves.toEqual(DARK)
  })

  it('keeps system as system, so an OS appearance change still reaches the app', async () => {
    await invoke('theme:set', { preference: 'dark' })
    await expect(invoke('theme:set', { preference: 'system' })).resolves.toEqual(SYSTEM)

    expect(store.settings.readTheme()).toBe('system')
    expect(applyTheme).toHaveBeenLastCalledWith('system')
  })

  it('rewrites the preference without a relaunch', async () => {
    await invoke('theme:set', { preference: 'dark' })
    await expect(invoke('theme:set', { preference: 'light' })).resolves.toEqual(LIGHT)

    expect(store.settings.readTheme()).toBe('light')
    expect(applyTheme).toHaveBeenLastCalledWith('light')
  })

  it('refuses a value outside the three states and applies nothing', async () => {
    const answer = await invoke('theme:set', { preference: 'sepia' })

    expect(answer).toMatchObject({ ok: false, error: { code: 'VALIDATION_FAILED' } })
    expect(store.settings.readTheme()).toBe('system')
    expect(applyTheme).not.toHaveBeenCalled()
  })

  it('follows the store back to system when a reset clears the recorded preference', async () => {
    await invoke('theme:set', { preference: 'dark' })

    await invoke('setup:reset')

    expect(store.settings.readTheme()).toBe('system')
    expect(applyTheme).toHaveBeenLastCalledWith('system')
  })
})

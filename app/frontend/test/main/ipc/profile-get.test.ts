import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { fixedClock } from '../../../src/main/domain/clock'
import { registerOperations } from '../../../src/main/ipc'
import { createHandlers } from '../../../src/main/ipc/handlers'
import type { Store } from '../../../src/main/store'
import { createBridge } from '../../../src/preload/bridge'
import { SEEDED_PROFILE } from '../../fixtures/profile'
import { TempStore } from '../store/temp-store'
import { FakeRegistrar } from './fake-registrar'
import { unavailableCalendarFeed } from '../support/calendar-feed'
import { ignoreTheme } from '../support/theme'

describe('the profile:get operation', () => {
  let temp: TempStore
  let store: Store
  let registrar: FakeRegistrar

  beforeEach(() => {
    temp = new TempStore()
    store = temp.open()
    registrar = new FakeRegistrar()

    registerOperations(registrar, createHandlers(store, fixedClock('2026-01-05T13:00:00Z'), unavailableCalendarFeed, ignoreTheme))
  })

  afterEach(() => {
    temp.dispose()
  })

  it('reads the seeded profile from a real store, through the validated channel', async () => {
    await expect(registrar.invoke('profile:get')).resolves.toEqual({
      ok: true,
      data: { ...SEEDED_PROFILE, id: expect.any(Number) }
    })
  })

  it('reports PROFILE_MISSING when the row is gone, rather than failing to serialise', async () => {
    store.database.run('DELETE FROM engineer_profile')

    await expect(registrar.invoke('profile:get')).resolves.toEqual({
      ok: false,
      error: { code: 'PROFILE_MISSING', message: 'No engineer profile found to delete' }
    })
  })

  it('carries the seeded profile from the database to the preload bridge in one call', async () => {
    // The whole chain the window uses, minus Electron: the real bridge over the real registry over
    // the seeded store, with both schemas parsing in between.
    const bridge = createBridge((channel, payload) => registrar.invoke(channel, payload), () => () => {})

    await expect(bridge.profile.get()).resolves.toEqual({
      ok: true,
      data: { ...SEEDED_PROFILE, id: expect.any(Number) }
    })
  })
})

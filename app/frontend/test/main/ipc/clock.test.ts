import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { fixedClock } from '../../../src/main/domain/clock'
import { registerOperations } from '../../../src/main/ipc'
import { createHandlers } from '../../../src/main/ipc/handlers'
import type { Store } from '../../../src/main/store'
import { TempStore } from '../store/temp-store'
import { unavailableCalendarFeed } from '../support/calendar-feed'
import { FakeRegistrar } from './fake-registrar'
import { ignoreTheme } from '../support/theme'

/**
 * `clock:now` (#500) is the renderer's only clock read. The suite pins the injected clock to an
 * instant at which the business zone's wall clock and UTC disagree on both the day and the hour, so
 * a app that answered the machine's zone instead of Amsterdam could not pass.
 */
describe('the clock operation', () => {
  let temp: TempStore
  let store: Store
  let registrar: FakeRegistrar

  beforeEach(() => {
    temp = new TempStore()
    store = temp.open()
    registrar = new FakeRegistrar()

    // 23:30Z on 4 January is 00:30 on 5 January in Amsterdam.
    registerOperations(
      registrar,
      createHandlers(store, fixedClock('2026-01-04T23:30:00Z'), unavailableCalendarFeed, ignoreTheme)
    )
  })

  afterEach(() => {
    temp.dispose()
  })

  it('answers the business wall clock to the minute, not the machine zone and not an instant', async () => {
    const result = await registrar.invoke('clock:now')

    expect(result).toEqual({ ok: true, data: { now: '2026-01-05T00:30' } })
  })

  it('refuses a payload the operation does not take', async () => {
    const result = await registrar.invoke('clock:now', { now: 'anything' })

    expect(result.ok).toBe(false)
    expect(!result.ok && result.error.code).toBe('VALIDATION_FAILED')
  })
})

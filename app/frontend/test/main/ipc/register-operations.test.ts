import { afterEach, describe, expect, it, vi } from 'vitest'
import { operationNames } from '../../../src/contract/names'
import type { EngineerProfile } from '../../../src/contract/profile'
import { AppError } from '../../../src/contract/result'
import { registerOperations, type OperationHandlers } from '../../../src/main/ipc'
import { SEEDED_PROFILE } from '../../fixtures/profile'
import { FakeRegistrar } from './fake-registrar'

function registered(overrides: Partial<OperationHandlers> = {}): FakeRegistrar {
  const registrar = new FakeRegistrar()

  // This suite drives `profile:get` and answers every other channel with a rejection: the map needs an
  // entry per declared operation, and each one's own suite is what proves it.
  const unused = Object.fromEntries(
    operationNames.map((name) => [name, () => Promise.reject(new Error(`${name} is not used here`))])
  ) as unknown as OperationHandlers

  registerOperations(registrar, { ...unused, 'profile:get': () => SEEDED_PROFILE, ...overrides })

  return registrar
}

/** INTERNAL paths log in the main process on purpose; the tests assert that, not the noise. */
function quiet(): ReturnType<typeof vi.spyOn> {
  return vi.spyOn(console, 'error').mockImplementation(() => undefined)
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('registerOperations', () => {
  it('listens on exactly the declared channels, so an undeclared one is unreachable', async () => {
    const registrar = registered()

    expect([...registrar.listeners.keys()].sort()).toEqual([...operationNames].sort())

    // The fake rejects the way Electron does when no listener exists; the list above is the
    // assertion that matters, because the preload has no method that could name another channel.
    await expect(registrar.invoke('engineer/delete')).rejects.toThrow(
      "No handler registered for 'engineer/delete'"
    )
  })

  it('rejects a payload the operation does not accept, before the use case runs', async () => {
    const handler = vi.fn(() => SEEDED_PROFILE)
    const registrar = registered({ 'profile:get': handler })

    const result = await registrar.invoke('profile:get', { id: 1 })

    expect(result).toEqual({
      ok: false,
      error: {
        code: 'VALIDATION_FAILED',
        message: expect.any(String),
        details: [{ field: '', message: expect.any(String) }]
      }
    })
    expect(handler).not.toHaveBeenCalled()
  })

  it("answers with the use case's result inside the envelope", async () => {
    await expect(registered().invoke('profile:get')).resolves.toEqual({
      ok: true,
      data: SEEDED_PROFILE
    })
  })

  it("keeps an AppError's own code instead of flattening it to INTERNAL", async () => {
    const registrar = registered({
      'profile:get': () => {
        throw new AppError('PROFILE_MISSING', 'No profile to read.')
      }
    })

    await expect(registrar.invoke('profile:get')).resolves.toEqual({
      ok: false,
      error: { code: 'PROFILE_MISSING', message: 'No profile to read.' }
    })
  })

  it('resolves an unexpected throw to INTERNAL, keeping its message out of the envelope', async () => {
    const log = quiet()
    const registrar = registered({
      'profile:get': () => {
        throw new Error('SQLITE_ERROR: no such table: engineer_profile (at /Users/me/app.db)')
      }
    })

    const result = await registrar.invoke('profile:get')

    expect(result).toEqual({ ok: false, error: { code: 'INTERNAL', message: expect.any(String) } })
    expect(JSON.stringify(result)).not.toContain('SQLITE_ERROR')
    expect(JSON.stringify(result)).not.toContain('/Users/me')
    expect(log).toHaveBeenCalled()
  })

  it('does the same for something thrown that is not an Error', async () => {
    quiet()

    const registrar = registered({
      'profile:get': () => {
        // A thrown string is the classic way an error escapes a promise chain unshaped.
        throw 'boom'
      }
    })

    await expect(registrar.invoke('profile:get')).resolves.toEqual({
      ok: false,
      error: { code: 'INTERNAL', message: expect.any(String) }
    })
  })

  it("refuses data that does not match the operation's output schema", async () => {
    quiet()

    // '1' instead of '1.00': the scale is gone, which is the bug the exact-decimal schema exists to
    // catch. The renderer must get a code, never the malformed profile.
    const registrar = registered({ 'profile:get': () => ({ ...SEEDED_PROFILE, hourlyRate: '1' }) })

    await expect(registrar.invoke('profile:get')).resolves.toEqual({
      ok: false,
      error: { code: 'INTERNAL', message: expect.any(String) }
    })
  })

  it('turns a throw from the output parse into an envelope, not a rejected call', async () => {
    quiet()

    // Reading the result throws, half-way through validating it: guarding only the use case would
    // let this rejection escape the boundary.
    const hostile: EngineerProfile = {
      ...SEEDED_PROFILE,
      get calendarFeedUrl(): string | null {
        throw new Error('the row could not be read')
      }
    }
    const registrar = registered({ 'profile:get': () => hostile })

    await expect(registrar.invoke('profile:get')).resolves.toEqual({
      ok: false,
      error: { code: 'INTERNAL', message: expect.any(String) }
    })
  })
})

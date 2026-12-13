import { describe, expect, it, vi } from 'vitest'
import { fixedClock } from '../../../src/main/domain/clock'
import { registerOperations } from '../../../src/main/ipc'
import { createHandlers } from '../../../src/main/ipc/handlers'
import type { UpdateService } from '../../../src/main/updater/service'
import type { UpdateOutcome } from '../../../src/main/updater/check'
import { unavailableCalendarFeed } from '../support/calendar-feed'
import { TempStore } from '../store/temp-store'
import { FakeRegistrar } from './fake-registrar'

/**
 * Settings → Data's two reads (#612): the versions the pane prints, and the check it asks for. The
 * service is a stub here — the decisions it makes are `updater/`'s — so the suite pins the envelope
 * the pane receives, including that a quiet check opens no dialog and that only the three sentences
 * the state vocabulary has can cross.
 */
function service(options: {
  version?: string
  staged?: string | null
  outcome?: UpdateOutcome
  dismissed?: boolean
  enabled?: boolean
} = {}): UpdateService & { check: ReturnType<typeof vi.fn> } {
  const outcome: UpdateOutcome =
    options.outcome ?? { kind: 'up-to-date', version: options.version ?? '1.3.0' }
  const state = { dismissed: options.dismissed ?? false, enabled: options.enabled ?? true }

  return {
    check: vi.fn(async () => outcome),
    status: () => ({
      version: options.version ?? '1.3.0',
      staged: options.staged ?? null,
      dismissed: state.dismissed,
      enabled: state.enabled
    }),
    restart: vi.fn(),
    dismiss: vi.fn(() => {
      state.dismissed = true
    }),
    setEnabled: vi.fn((enabled: boolean) => {
      state.enabled = enabled
    }),
    start: vi.fn(),
    dispose: vi.fn()
  }
}

function harness(updates: UpdateService) {
  const temp = new TempStore()
  const registrar = new FakeRegistrar()
  const store = temp.open()

  registerOperations(
    registrar,
    createHandlers(
      store,
      fixedClock('2026-01-05T13:00:00Z'),
      unavailableCalendarFeed,
      () => undefined,
      updates
    )
  )

  return {
    invoke: (channel: string, payload?: unknown) => registrar.invoke(channel, payload),
    store,
    dispose: () => temp.dispose()
  }
}

describe('the update operations', () => {
  it('answers the running version and the staged one, or null', async () => {
    const test = harness(service({ version: '1.3.0' }))

    await expect(test.invoke('update:status')).resolves.toEqual({
      ok: true,
      data: { version: '1.3.0', staged: null, dismissed: false, enabled: true }
    })

    test.dispose()
  })

  it('names a staged build before any check has run in this window', async () => {
    const test = harness(service({ version: '1.3.0', staged: '1.4.0' }))

    await expect(test.invoke('update:status')).resolves.toEqual({
      ok: true,
      data: { version: '1.3.0', staged: '1.4.0', dismissed: false, enabled: true }
    })

    test.dispose()
  })

  it('records a dismissal in main and answers the status it leaves behind', async () => {
    const updates = service({ version: '1.3.0', staged: '1.4.0' })
    const test = harness(updates)

    await expect(test.invoke('update:dismiss')).resolves.toEqual({
      ok: true,
      data: { version: '1.3.0', staged: '1.4.0', dismissed: true, enabled: true }
    })
    expect(updates.dismiss).toHaveBeenCalledOnce()

    test.dispose()
  })

  it('persists the automatic-updates switch, turns the service, and checks when turned back on', async () => {
    const updates = service({ version: '1.3.0' })
    const test = harness(updates)

    await expect(test.invoke('update:setEnabled', { enabled: false })).resolves.toEqual({
      ok: true,
      data: { version: '1.3.0', staged: null, dismissed: false, enabled: false }
    })
    expect(test.store.settings.readAutoUpdate()).toBe(false)
    expect(updates.setEnabled).toHaveBeenCalledWith(false)
    expect(updates.check).not.toHaveBeenCalled()

    await test.invoke('update:setEnabled', { enabled: true })

    expect(test.store.settings.readAutoUpdate()).toBe(true)
    expect(updates.setEnabled).toHaveBeenCalledWith(true)
    expect(updates.check).toHaveBeenCalledWith({ interactive: false })

    test.dispose()
  })

  it('asks for a quiet check and passes an up-to-date answer through', async () => {
    const updates = service({ outcome: { kind: 'up-to-date', version: '1.3.0' } })
    const test = harness(updates)

    await expect(test.invoke('update:check')).resolves.toEqual({
      ok: true,
      data: { kind: 'up-to-date', version: '1.3.0' }
    })
    // No dialog over the pane: the pane prints the answer itself.
    expect(updates.check).toHaveBeenCalledWith({ interactive: false })

    test.dispose()
  })

  it('passes a ready answer through with the version to restart into', async () => {
    const test = harness(
      service({
        outcome: { kind: 'ready', version: '1.4.0', bundle: '/tmp/staged/Duty Tracker.app' }
      })
    )

    // The staged bundle's path is main's business: the envelope names the version and nothing else.
    await expect(test.invoke('update:check')).resolves.toEqual({
      ok: true,
      data: { kind: 'ready', version: '1.4.0' }
    })

    test.dispose()
  })

  it.each([
    [{ kind: 'offline', message: 'The update source could not be reached.' }, 'The update source could not be reached.'],
    [{ kind: 'invalid', message: 'Update 1.4.0 is not signed by the key this app trusts.' }, 'Update 1.4.0 is not signed by the key this app trusts.'],
    [{ kind: 'failed', message: 'The archive did not unpack.' }, 'The archive did not unpack.']
  ] as const)('reduces %o to the pane’s one failure sentence', async (outcome, message) => {
    const test = harness(service({ outcome }))

    await expect(test.invoke('update:check')).resolves.toEqual({
      ok: true,
      data: { kind: 'failed', message }
    })

    test.dispose()
  })

  it('turns a refused downgrade into a sentence that names why', async () => {
    const test = harness(service({ outcome: { kind: 'refused', version: '1.2.0', reason: 'downgrade' } }))

    await expect(test.invoke('update:check')).resolves.toEqual({
      ok: true,
      data: {
        kind: 'failed',
        message: 'The latest published release is 1.2.0, which is older than this build.'
      }
    })

    test.dispose()
  })
})

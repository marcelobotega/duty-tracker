import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fixedClock } from '../../../src/main/domain/clock'
import { registerOperations } from '../../../src/main/ipc'
import type { Store } from '../../../src/main/store'
import { unavailableCalendarFeed } from '../support/calendar-feed'
import { TempStore } from '../store/temp-store'
import { FakeRegistrar } from '../ipc/fake-registrar'

const { writeText } = vi.hoisted(() => ({ writeText: vi.fn() }))

vi.mock('electron', () => ({ clipboard: { writeText } }))

// Imported after the mock is in place, because both modules reach Electron.
const { createHandlers } = await import('../../../src/main/ipc/handlers')
const { writeClipboardText } = await import('../../../src/main/platform/clipboard')

describe('the clipboard write', () => {
  let temp: TempStore
  let store: Store
  let registrar: FakeRegistrar
  let writeClipboard: ReturnType<typeof vi.fn<(text: string) => void>>

  const invoke = (payload: unknown) => registrar.invoke('clipboard:writeText', payload)

  beforeEach(() => {
    writeText.mockReset()

    temp = new TempStore()
    store = temp.open()
    registrar = new FakeRegistrar()
    writeClipboard = vi.fn()

    registerOperations(
      registrar,
      createHandlers(
        store,
        fixedClock('2026-01-05T13:00:00Z'),
        unavailableCalendarFeed,
        vi.fn(),
        undefined,
        () => {},
        writeClipboard
      )
    )
  })

  afterEach(() => {
    temp.dispose()
  })

  it('writes the text through Electron’s clipboard', () => {
    writeClipboardText('{"periodId":7}')

    expect(writeText).toHaveBeenCalledExactlyOnceWith('{"periodId":7}')
  })

  it('hands the request to the injected writer and answers the void envelope', async () => {
    await expect(invoke({ text: '{"periodId":7}' })).resolves.toEqual({
      ok: true,
      data: undefined
    })

    expect(writeClipboard).toHaveBeenCalledExactlyOnceWith('{"periodId":7}')
  })

  it('refuses an empty text before the writer is reached', async () => {
    const answer = await invoke({ text: '' })

    expect(answer).toMatchObject({ ok: false, error: { code: 'VALIDATION_FAILED' } })
    expect(writeClipboard).not.toHaveBeenCalled()
  })

  it('refuses a payload that carries no text', async () => {
    const answer = await invoke({})

    expect(answer).toMatchObject({ ok: false, error: { code: 'VALIDATION_FAILED' } })
    expect(writeClipboard).not.toHaveBeenCalled()
  })
})

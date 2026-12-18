import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fixedClock } from '../../../src/main/domain/clock'
import { registerOperations } from '../../../src/main/ipc'
import { createHandlers } from '../../../src/main/ipc/handlers'
import type { Store } from '../../../src/main/store'
import { unavailableCalendarFeed } from '../support/calendar-feed'
import { ignoreTheme } from '../support/theme'
import { TempStore } from '../store/temp-store'
import { FakeRegistrar } from './fake-registrar'

describe('the external:open operation', () => {
  let temp: TempStore
  let store: Store
  let registrar: FakeRegistrar
  let openExternal: ReturnType<typeof vi.fn<(url: string) => void>>

  const invoke = (payload?: unknown) => registrar.invoke('external:open', payload)

  beforeEach(() => {
    temp = new TempStore()
    store = temp.open()
    registrar = new FakeRegistrar()
    openExternal = vi.fn<(url: string) => void>()

    registerOperations(
      registrar,
      createHandlers(
        store,
        fixedClock('2026-01-05T13:00:00Z'),
        unavailableCalendarFeed,
        ignoreTheme,
        undefined,
        undefined,
        openExternal
      )
    )
  })

  afterEach(() => {
    temp.dispose()
  })

  it.each(['https://example.com/docs?x=1', 'http://example.com/', 'mailto:someone@example.com'])(
    'opens an allowlisted URL %s',
    async (url) => {
      await expect(invoke({ url })).resolves.toEqual({ ok: true, data: undefined })
      expect(openExternal).toHaveBeenCalledExactlyOnceWith(url)
    }
  )

  it.each([
    'javascript:alert(1)',
    'file:///etc/passwd',
    'app://bundle/index.html',
    'not a url',
    ''
  ])('refuses %s with VALIDATION_FAILED and opens nothing', async (url) => {
    const result = await invoke({ url })

    expect(result).toEqual({
      ok: false,
      error: {
        code: 'VALIDATION_FAILED',
        message: 'The request did not pass validation.',
        details: [{ field: 'url', message: 'Only https, http and mailto URLs can be opened.' }]
      }
    })
    expect(openExternal).not.toHaveBeenCalled()
  })

  it('refuses a payload that is not the declared shape', async () => {
    const result = await invoke({ url: 42 })

    expect(result).toMatchObject({ ok: false, error: { code: 'VALIDATION_FAILED' } })
    expect(openExternal).not.toHaveBeenCalled()
  })
})

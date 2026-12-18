import { describe, expect, it, vi } from 'vitest'
import type { Result } from '../../../src/contract/result'

const { handle } = vi.hoisted(() => ({ handle: vi.fn() }))

vi.mock('electron', () => ({ ipcMain: { handle } }))

// Imported after the mock is in place, because this is the module that imports Electron.
const { electronRegistrar } = await import('../../../src/main/platform/ipc')

describe('electronRegistrar', () => {
  it('puts each channel on ipcMain.handle and forwards only the payload', async () => {
    const listener = vi.fn(
      async (payload: unknown): Promise<Result<unknown>> => ({ ok: true, data: payload })
    )
    const registrar = electronRegistrar()

    registrar.handle('profile:get', listener)

    expect(handle).toHaveBeenCalledWith('profile:get', expect.any(Function))

    const registered = handle.mock.calls.at(-1)?.[1] as (
      event: unknown,
      payload: unknown
    ) => Promise<Result<unknown>>

    // The Electron event is dropped: nothing a use case may read travels with the payload.
    await expect(registered({ sender: 'the window' }, undefined)).resolves.toEqual({
      ok: true,
      data: undefined
    })
    expect(listener).toHaveBeenCalledWith(undefined)
  })

  it('drops a sidebar:set report from a sender that is not the window (#675)', async () => {
    const listener = vi.fn(
      async (payload: unknown): Promise<Result<unknown>> => ({ ok: true, data: payload })
    )
    const own = { id: 'main-window' }
    const registrar = electronRegistrar((sender) => sender === own)

    registrar.handle('sidebar:set', listener)

    const registered = handle.mock.calls.at(-1)?.[1] as (
      event: unknown,
      payload: unknown
    ) => Promise<Result<unknown>>

    await registered({ sender: { id: 'stranger' } }, { open: true })
    expect(listener).not.toHaveBeenCalled()

    await registered({ sender: own }, { open: true })
    expect(listener).toHaveBeenCalledWith({ open: true })

    listener.mockClear()
    registrar.handle('profile:get', listener)
    const other = handle.mock.calls.at(-1)?.[1] as (
      event: unknown,
      payload: unknown
    ) => Promise<Result<unknown>>
    await other({ sender: { id: 'stranger' } }, undefined)
    expect(listener).toHaveBeenCalledOnce()
  })
})

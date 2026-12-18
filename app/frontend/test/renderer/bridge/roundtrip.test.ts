import { beforeEach, describe, expect, it, vi } from 'vitest'

const runtime = vi.hoisted(() => ({
  byID: vi.fn(),
  on: vi.fn(() => () => undefined)
}))

vi.mock('@wailsio/runtime', () => ({
  Call: { ByID: runtime.byID },
  Create: { Events: {} },
  CancellablePromise: Promise,
  Events: { On: runtime.on }
}))

const { createWailsBridge } = await import('~/bridge')

beforeEach(() => {
  runtime.byID.mockReset()
})

describe('clock:now through the generated binding and adapter', () => {
  it('round-trips the generated ClockService.Now result into the envelope', async () => {
    runtime.byID.mockResolvedValue({ now: '2026-01-05T00:30' })
    const bridge = createWailsBridge()

    await expect(bridge.clock.now()).resolves.toEqual({
      ok: true,
      data: { now: '2026-01-05T00:30' }
    })
    expect(runtime.byID).toHaveBeenCalledTimes(1)
    expect(typeof runtime.byID.mock.calls[0]?.[0]).toBe('number')
  })

  it('maps a generated binding rejection cause into the failure envelope', async () => {
    runtime.byID.mockRejectedValue({
      cause: { code: 'PROFILE_MISSING', message: 'No engineer profile found to delete' }
    })
    const bridge = createWailsBridge()

    await expect(bridge.clock.now()).resolves.toEqual({
      ok: false,
      error: { code: 'PROFILE_MISSING', message: 'No engineer profile found to delete' }
    })
  })
})

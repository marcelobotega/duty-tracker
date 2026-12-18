import { describe, expect, it, vi } from 'vitest'
import type { AppCommand } from '../../../src/contract/commands'
import { APP_COMMAND_CHANNEL } from '../../../src/contract/commands'
import { createCommandSubscription } from '../../../src/preload/commands'

/** The two ipcRenderer calls the preload's transport makes, recorded rather than run. */
function transport() {
  const listeners = new Map<string, (payload: unknown) => void>()

  return {
    listeners,
    on: vi.fn((channel: string, listener: (payload: unknown) => void) => {
      listeners.set(channel, listener)

      return () => listeners.delete(channel)
    })
  }
}

describe('the preload command subscription', () => {
  it('listens on the one declared channel and hands the payload over', () => {
    const channel = transport()
    const listener = vi.fn()
    const subscribe = createCommandSubscription(channel)

    const unsubscribe = subscribe(listener)

    expect(channel.on).toHaveBeenCalledWith(APP_COMMAND_CHANNEL, expect.any(Function))

    channel.listeners.get('app:command')?.({
      type: 'log-incident',
      periodId: 7
    })

    expect(listener).toHaveBeenCalledWith({ type: 'log-incident', periodId: 7 } satisfies AppCommand)

    unsubscribe()
    expect(channel.listeners.has('app:command')).toBe(false)
  })
})

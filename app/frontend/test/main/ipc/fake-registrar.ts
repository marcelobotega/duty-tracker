import type { Result } from '../../../src/contract/result'
import type { IpcRegistrar } from '../../../src/main/ipc'

type Listener = (payload: unknown) => Promise<Result<unknown>>

/**
 * Stands in for `ipcMain`: it records the listeners the registry installs and calls them the way
 * the renderer would. Invoking a channel with no listener is what Electron itself does — there is
 * no dispatcher that could answer for a channel nobody registered.
 */
export class FakeRegistrar implements IpcRegistrar {
  readonly listeners = new Map<string, Listener>()

  handle(channel: string, listener: Listener): void {
    this.listeners.set(channel, listener)
  }

  invoke(channel: string, payload?: unknown): Promise<Result<unknown>> {
    const listener = this.listeners.get(channel)

    if (listener === undefined) {
      return Promise.reject(new Error(`No handler registered for '${channel}'`))
    }

    return listener(payload)
  }
}

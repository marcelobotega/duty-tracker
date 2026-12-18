import { ipcMain } from 'electron'
import type { IpcRegistrar } from '../ipc'

/** Binds the IPC layer to Electron. `ipcMain` is imported here and nowhere else. */
export function electronRegistrar(
  isTrustedSender?: (sender: unknown) => boolean
): IpcRegistrar {
  return {
    handle(channel, listener) {
      // The preload always sends exactly one payload; the Electron event itself carries nothing the
      // use case is allowed to look at.
      ipcMain.handle(channel, (event, payload: unknown) => {
        if (
          channel === 'sidebar:set' &&
          isTrustedSender !== undefined &&
          !isTrustedSender(event.sender)
        ) {
          return Promise.resolve({ ok: true, data: undefined })
        }

        return listener(payload)
      })
    }
  }
}

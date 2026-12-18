import { contextBridge, ipcRenderer } from 'electron'
import type { OperationName } from '~/contract/operations'
import { createBridge } from './bridge'
import { createCommandSubscription } from './commands'

// One named method per declared operation, and nothing else: no generic `invoke` reaches the
// renderer, so a channel the contract does not declare has no path across the boundary. The command
// subscription listens on the one declared channel, `app:command` (#506).
contextBridge.exposeInMainWorld(
  'api',
  createBridge(
    (channel: OperationName, payload: unknown) => ipcRenderer.invoke(channel, payload),
    createCommandSubscription({
      on(channel, listener) {
        const forward = (_event: unknown, payload: unknown): void => listener(payload)

        ipcRenderer.on(channel, forward)

        return () => {
          ipcRenderer.removeListener(channel, forward)
        }
      }
    })
  )
)

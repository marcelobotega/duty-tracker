import type { DutyTrackerBridge } from '~/contract/bridge'
import type { AppCommand } from '~/contract/commands'
import { operationNames } from '~/contract/names'
import type { OperationName } from '~/contract/operations'

/**
 * The one thing the bridge needs from Electron. Injected rather than imported so this module is
 * testable without a process, and so `index.ts` stays the only file that touches `ipcRenderer`.
 */
export type Invoke = (channel: OperationName, payload: unknown) => Promise<unknown>

/** Subscribes to the main process's commands; the returned function unsubscribes. */
export type Subscribe = (listener: (command: AppCommand) => void) => () => void

/**
 * Builds `window.api` from the contract's channel list: one nested method per declared
 * operation (`profile:get` → `profile.get`), and no way to name a channel that is not in it. The
 * object is frozen so page code cannot swap an operation for its own function.
 */
export function createBridge(invoke: Invoke, subscribe: Subscribe): DutyTrackerBridge {
  const namespaces: Record<string, Record<string, (payload: unknown) => Promise<unknown>>> = {}

  for (const name of operationNames) {
    const separator = name.indexOf(':')
    const namespace = name.slice(0, separator)
    const method = name.slice(separator + 1)
    const group = (namespaces[namespace] ??= {})

    group[method] = (payload) => invoke(name, payload)
  }

  return deepFreeze({ ...namespaces, commands: { on: subscribe } }) as DutyTrackerBridge
}

function deepFreeze<Value>(value: Value): Value {
  for (const child of Object.values(value as Record<string, unknown>)) {
    if (typeof child === 'object' && child !== null) {
      deepFreeze(child)
    }
  }

  return Object.freeze(value)
}

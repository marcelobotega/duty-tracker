import { vi } from 'vitest'
import type { AppCommand } from '../../../src/contract/commands'
import type { OperationName } from '../../../src/contract/operations'
import type { EngineerProfile } from '../../../src/contract/profile'
import type { Result } from '../../../src/contract/result'
import { createBridge } from '../../../src/preload/bridge'

/**
 * The command listeners the mounted shell subscribed (#506). Main's commands are delivered by the
 * test, through the same bridge the window uses, so a screen that forgot to subscribe shows it.
 */
const commandListeners = new Set<(command: AppCommand) => void>()

/** What the main process does when a tray row is clicked. */
export function emitAppCommand(command: AppCommand): void {
  for (const listener of [...commandListeners]) {
    listener(command)
  }
}

function subscribe(listener: (command: AppCommand) => void): () => void {
  commandListeners.add(listener)

  return () => {
    commandListeners.delete(listener)
  }
}

function resetCommands(): void {
  commandListeners.clear()
}

export { SEEDED_PROFILE } from '../../fixtures/profile'

/**
 * Installs a stub for the preload bridge, built by the real `createBridge` so its shape is the
 * contract's: a page that reaches for an operation the bridge does not expose fails to typecheck
 * here as well as in the app. The renderer tests answer `profile:get` and nothing else — every other
 * operation rejects, which is what a page calling one before its screen exists should see.
 */
export function installBridge(answer: () => Promise<Result<EngineerProfile>>): void {
  resetCommands()
  const bridge = createBridge(
    (channel: OperationName) =>
      channel === 'profile:get'
        ? answer()
        : Promise.reject(new Error(`the renderer stub does not answer ${channel}`)),
    subscribe
  )

  vi.stubGlobal('api', bridge)
}

/**
 * Installs a stub that answers any operation by name, for a page that drives several of them (the
 * calendar-feed screen, for one). The bridge is still the real one, so a channel the contract does
 * not declare has no method to call.
 */
export function installOperationsBridge(
  answer: (channel: OperationName, payload: unknown) => Promise<Result<unknown>>
): void {
  resetCommands()
  vi.stubGlobal(
    'api',
    createBridge((channel, payload) => answer(channel, payload), subscribe)
  )
}

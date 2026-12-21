import { vi } from 'vitest'
import type { WailsBridge } from '~/bridge'
import { wailsOperationNames, type WailsOperationName } from '~/bridge/operationNames'
import type { AppCommand } from '../../../src/contract/commands'
import type { EngineerProfile } from '../../../src/contract/profile'
import type { UpdateStatus } from '../../../src/contract/updates'
import type { Result } from '../../../src/contract/result'

/**
 * The command listeners the mounted shell subscribed (#506). Go's commands are delivered by the
 * test, through the same bridge the window uses, so a screen that forgot to subscribe shows it.
 */
const commandListeners = new Set<(command: AppCommand) => void>()

const updateListeners = new Set<(status: UpdateStatus) => void>()

/** What the app does when a tray row or menu item is clicked. */
export function emitAppCommand(command: AppCommand): void {
  for (const listener of [...commandListeners]) {
    listener(command)
  }
}

export function emitUpdate(status: UpdateStatus): void {
  for (const listener of [...updateListeners]) {
    listener(status)
  }
}

function subscribe(listener: (command: AppCommand) => void): () => void {
  commandListeners.add(listener)

  return () => {
    commandListeners.delete(listener)
  }
}

function subscribeUpdates(listener: (status: UpdateStatus) => void): () => void {
  updateListeners.add(listener)

  return () => {
    updateListeners.delete(listener)
  }
}

function resetCommands(): void {
  commandListeners.clear()
  updateListeners.clear()
}

export { SEEDED_PROFILE } from '../../fixtures/profile'

type StubHandler = (channel: WailsOperationName, payload: unknown) => Promise<Result<unknown>>

function createStubBridge(answer: StubHandler): WailsBridge {
  const namespaces: Record<string, Record<string, (input: unknown) => Promise<Result<unknown>>>> =
    {}

  for (const name of wailsOperationNames) {
    const separator = name.indexOf(':')
    const namespace = name.slice(0, separator)
    const method = name.slice(separator + 1)
    const group = (namespaces[namespace] ??= {})

    group[method] = (input) => answer(name, input)
  }

  return deepFreeze({
    ...namespaces,
    commands: { on: subscribe },
    updates: { ...(namespaces.updates ?? {}), on: subscribeUpdates }
  }) as WailsBridge
}

function deepFreeze<Value>(value: Value): Value {
  for (const child of Object.values(value as Record<string, unknown>)) {
    if (typeof child === 'object' && child !== null) {
      deepFreeze(child)
    }
  }

  return Object.freeze(value)
}

/**
 * Installs a stub for the bridge adapter so its shape is the operation table's: a page that reaches
 * for an operation the adapter does not expose fails to typecheck here as well as in the app. The
 * renderer tests answer `profile:get` and nothing else — every other operation rejects, which is
 * what a page calling one before its screen exists should see.
 */
export function installBridge(answer: () => Promise<Result<EngineerProfile>>): void {
  resetCommands()
  const bridge = createStubBridge((channel) =>
    channel === 'profile:get'
      ? answer()
      : Promise.reject(new Error(`the renderer stub does not answer ${channel}`))
  )

  vi.stubGlobal('api', bridge)
}

/**
 * Installs a stub that answers any operation by name, for a page that drives several of them (the
 * calendar-feed screen, for one). The bridge is built from the adapter's operation table, so an
 * operation name the table does not declare has no method to call.
 */
export function installOperationsBridge(
  answer: (channel: WailsOperationName, payload: unknown) => Promise<Result<unknown>>
): void {
  resetCommands()
  vi.stubGlobal('api', createStubBridge(answer))
}

import { vi, type Mock } from 'vitest'
import type { WailsOperationName } from '~/bridge/operationNames'
import type { ErrorCode, FieldIssue, Result } from '../../../src/contract/result'
import type { SetupStatus } from '../../../src/contract/setup'
import { installOperationsBridge } from './bridge'

// A handler may answer late — the suite that proves a busy control has to keep one write pending.
export type BridgeHandler = (payload: unknown) => Result<unknown> | Promise<Result<unknown>>

/**
 * Installs a bridge that answers the operations a test names and rejects the rest. The bridge is
 * built from the adapter's operation table, so an operation the table does not declare has no
 * method to call, exactly as in the window.
 */
export function installMockBridge(
  answers: Partial<Record<WailsOperationName, BridgeHandler>>
): void {
  installOperationsBridge((channel, payload) => {
    const handler = answers[channel]

    return handler
      ? Promise.resolve(handler(payload))
      : Promise.reject(new Error(`the renderer stub does not answer ${channel}`))
  })
}

export function success<Data>(data: Data): Result<Data> {
  return { ok: true, data }
}

/**
 * A store that has already been through the first run (#504). Every screen but the wizard's own suite
 * mounts through `App`, whose gate asks `setup:status` before it renders anything, so the answer is
 * shared here instead of restated in five suites.
 */
export const SET_UP = success<SetupStatus>({
  completed: true,
  completedAt: '2026-01-05T14:00'
})

export function failure(
  code: ErrorCode,
  message: string,
  details?: FieldIssue[]
): Result<never> {
  return details === undefined
    ? { ok: false, error: { code, message } }
    : { ok: false, error: { code, message, details } }
}

/** A handler that records what it was called with while answering `answer`. */
export function recording(answer: Result<unknown>): Mock<BridgeHandler> {
  return vi.fn<BridgeHandler>(() => answer)
}

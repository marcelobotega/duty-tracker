import type { DutyTrackerBridge } from '~/contract/bridge'
import type { Result } from '~/contract/result'
import { ApiError } from './errors'

export type { EngineerProfile } from '~/contract/profile'
export type { ErrorCode, Failure, FieldIssue, Result, Success } from '~/contract/result'
export {
  ApiError,
  fieldErrors,
  isApiError,
  isValidationFailure,
  messageForError,
  rethrowFieldFailure
} from './errors'
export { reportFailure, reportSuccess } from './toast'

/**
 * The renderer's only door to the main process: the preload bridge, typed by the shared contract.
 * Read through a function rather than captured once, so a test can install a stub bridge before the
 * first call.
 */
export function api(): DutyTrackerBridge {
  return window.api
}

/**
 * Unwraps the result envelope in one place. `ok: true` becomes the data a query or mutation wants;
 * `ok: false` becomes an `ApiError` carrying the code and, when the failure names inputs, the field
 * details a form shows. This is the only `result.ok` check in the renderer: every screen reads
 * through `call()`, and a debug route that printed the envelope itself is gone.
 */
export async function call<Data>(operation: () => Promise<Result<Data>>): Promise<Data> {
  const result = await operation()

  if (result.ok) {
    return result.data
  }

  throw new ApiError(result.error)
}

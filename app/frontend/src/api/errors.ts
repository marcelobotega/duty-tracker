import type { ErrorCode, FailureError, FieldIssue } from '~/contract/result'

/**
 * A failure the envelope carried, in the one shape the renderer handles. `call()` throws it and
 * nothing else in the renderer inspects `result.ok`, so an operation's refusal behaves like an
 * exception a composable can catch without the bridge's union leaking into every screen.
 */
export class ApiError extends Error {
  readonly code: ErrorCode

  /** Field-level complaints, when the refusal names an input rather than the request as a whole. */
  readonly details: readonly FieldIssue[]

  constructor(error: FailureError) {
    super(error.message)
    this.name = 'ApiError'
    this.code = error.code
    this.details = error.details ?? []
  }
}

export function isApiError(value: unknown): value is ApiError {
  return value instanceof ApiError
}

/**
 * A payload the contract refused, as opposed to a domain rule that said no. This is the failure a
 * form owns: it carries `details` keyed by the dotted field path, so the form can mark the input.
 */
export function isValidationFailure(value: unknown): value is ApiError {
  return value instanceof ApiError && value.code === 'VALIDATION_FAILED'
}

/** The field details, keyed by the dotted path the schema reported (`''` for the payload itself). */
export function fieldErrors(value: unknown): Readonly<Record<string, string>> {
  if (!isApiError(value)) {
    return {}
  }

  return Object.fromEntries(value.details.map((issue) => [issue.field, issue.message]))
}

export function messageForError(value: unknown, fallback = 'Please try again.'): string {
  const message = value instanceof Error ? value.message : ''

  return message.trim() === '' ? fallback : message
}

/**
 * The half of the failure contract a form owns: a failure that names fields is rethrown so the
 * screen that sent the payload can read `details` and mark its inputs or rows. A contract refusal
 * (`VALIDATION_FAILED`) and a domain refusal that carries a field path — a holiday's row, a
 * profile's input — both qualify; every other failure was reported as a toast when the mutation
 * settled, so a wrapper that catches it does nothing.
 */
export function rethrowFieldFailure(value: unknown): void {
  if (isApiError(value) && value.details.length > 0) {
    throw value
  }
}

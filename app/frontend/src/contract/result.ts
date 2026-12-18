/**
 * The envelope every operation answers with. Electron's IPC transport copies an error's message
 * and little else, so a thrown error cannot carry a code across the boundary: the code travels in
 * the result instead, and nothing thrown ever crosses it.
 */

/**
 * The complete set of failures an operation may report. A code that is not here cannot be sent.
 *
 * One code per domain error (`src/main/domain/errors.ts`), plus the two the boundary itself raises:
 * `VALIDATION_FAILED` for a payload its Zod schema rejected, and `INTERNAL` for a bug. The names stay
 * stable because they are the contract with the UI, and `PROFILE_MISSING` is already
 * documented that way. Written as data so the set can be checked at runtime — `errors.test.ts` fails
 * if a domain error has no code or a code has no error.
 */
export const ERROR_CODES = [
  'VALIDATION_FAILED',
  'INTERNAL',
  'PROFILE_MISSING',
  'PROFILE_ALREADY_EXISTS',
  'INVALID_PROFILE',
  'INVALID_HOURLY_RATE',
  'INVALID_STANDBY_PERCENTAGE',
  'INVALID_ON_CALL_PERIOD',
  'ON_CALL_PERIOD_MISSING',
  'ON_CALL_PERIOD_OVERLAP',
  'INVALID_PAGINATION',
  'INVALID_INCIDENT',
  'INCIDENT_MISSING',
  'INCIDENT_OVERLAP',
  'INCIDENT_DURING_WORKING_HOURS',
  'HOLIDAY_ALREADY_REGISTERED',
  'HOLIDAY_MISSING',
  'HOLIDAY_DATE_OUT_OF_PERIOD',
  'INVALID_COMPENSATION_RATE',
  'DUPLICATE_COMPENSATION_RATE',
  'COMPENSATION_RATE_MISSING',
  'PROTECTED_COMPENSATION_RATE',
  'CALENDAR_FEED_NOT_CONFIGURED',
  'INVALID_CALENDAR_FEED_URL',
  'CALENDAR_FEED_AUTHENTICATION',
  'CALENDAR_FEED_FETCH',
  'CALENDAR_FEED_PARSE'
] as const

export type ErrorCode = (typeof ERROR_CODES)[number]

/** One field-level complaint, so a form can point at the input that failed. */
export interface FieldIssue {
  /** Dotted path of the offending value; `''` when the payload as a whole was rejected. */
  readonly field: string
  readonly message: string
}

/**
 * What a failed operation reports. `details` is set when the failure has field-level detail:
 * `VALIDATION_FAILED` always, and the domain refusals that are about an input — the profile's, the
 * rate table's and a holiday's — carry the field they came from.
 */
export interface FailureError {
  readonly code: ErrorCode
  readonly message: string
  readonly details?: readonly FieldIssue[]
}

export interface Success<Data> {
  readonly ok: true
  readonly data: Data
}

export interface Failure {
  readonly ok: false
  readonly error: FailureError
}

export type Result<Data> = Success<Data> | Failure

export function success<Data>(data: Data): Success<Data> {
  return { ok: true, data }
}

export function failure(code: ErrorCode, message: string, details?: readonly FieldIssue[]): Failure {
  return {
    ok: false,
    error: details === undefined ? { code, message } : { code, message, details }
  }
}

/**
 * A failure the app means to report. Anything else that reaches the boundary is a bug and becomes
 * `INTERNAL`, so a use case says what it means rather than leaking whatever it caught.
 */
export class AppError extends Error {
  readonly code: ErrorCode

  readonly details: readonly FieldIssue[] | undefined

  constructor(
    code: ErrorCode,
    message: string,
    options: { readonly details?: readonly FieldIssue[]; readonly cause?: unknown } = {}
  ) {
    super(message, { cause: options.cause })
    this.name = 'AppError'
    this.code = code
    this.details = options.details
  }
}

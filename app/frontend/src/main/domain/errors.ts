import { AppError, type FieldIssue } from '~/contract/result'

/**
 * The domain's error set, one class per refusal, each carrying the `ErrorCode` it becomes on the IPC
 * boundary. `HolidayDateOutOfPeriodError` exists because a holiday dated outside its period has to be
 * refused where the screen can point at the row (#492).
 *
 * The messages are part of the operation contract, because the golden fixtures quote them. Where a
 * refusal has no argument the message is fixed here too; where it takes one, the caller supplies it.
 *
 * Every one of these is an `AppError`, so `src/main/ipc` turns it into its code instead of logging it
 * as an unexpected failure and answering `INTERNAL`.
 */
export class ProfileAlreadyExistsError extends AppError {
  constructor(message = 'An engineer profile already exists') {
    super('PROFILE_ALREADY_EXISTS', message)
  }
}

export class ProfileNotFoundError extends AppError {
  constructor(message = 'No engineer profile found to delete') {
    super('PROFILE_MISSING', message)
  }
}

export class InvalidProfileError extends AppError {
  constructor(message: string, field?: string) {
    super('INVALID_PROFILE', message, fieldDetails(field, message))
  }
}

export class InvalidHourlyRateError extends AppError {
  constructor(message = 'Hourly rate must be greater than 1', field?: string) {
    super('INVALID_HOURLY_RATE', message, fieldDetails(field, message))
  }
}

export class InvalidStandbyPercentageError extends AppError {
  constructor(message: string, field?: string) {
    super('INVALID_STANDBY_PERCENTAGE', message, fieldDetails(field, message))
  }
}

export class InvalidOnCallPeriodError extends AppError {
  constructor(message: string) {
    super('INVALID_ON_CALL_PERIOD', message)
  }
}

export class OnCallPeriodNotFoundError extends AppError {
  constructor(id: number) {
    super('ON_CALL_PERIOD_MISSING', `On-call period not found: ${id}`)
  }
}

export class OnCallPeriodOverlapError extends AppError {
  constructor() {
    super('ON_CALL_PERIOD_OVERLAP', 'The requested period overlaps with an existing on-call period.')
  }
}

export class InvalidPaginationError extends AppError {
  constructor(message: string) {
    super('INVALID_PAGINATION', message)
  }
}

export class InvalidIncidentError extends AppError {
  constructor(message: string) {
    super('INVALID_INCIDENT', message)
  }
}

export class IncidentNotFoundError extends AppError {
  constructor(id: number) {
    super('INCIDENT_MISSING', `Incident not found: ${id}`)
  }
}

export class IncidentOverlapError extends AppError {
  constructor() {
    super('INCIDENT_OVERLAP', 'Incident overlaps with an existing incident in the same on-call period')
  }
}

export class IncidentDuringWorkingHoursError extends AppError {
  constructor() {
    super('INCIDENT_DURING_WORKING_HOURS', 'All hours fall within working hours')
  }
}

export class HolidayAlreadyRegisteredError extends AppError {
  constructor(details?: readonly FieldIssue[]) {
    super('HOLIDAY_ALREADY_REGISTERED', 'Holiday already registered for this date', { details })
  }
}

/**
 * The holiday-date refusal #492 adds. A holiday dated outside its period would be inert, so the app
 * refuses it where the screen can point at the row.
 */
export class HolidayDateOutOfPeriodError extends AppError {
  constructor(message: string, details?: readonly FieldIssue[]) {
    super('HOLIDAY_DATE_OUT_OF_PERIOD', message, { details })
  }
}

export class HolidayNotFoundError extends AppError {
  constructor(message: string) {
    super('HOLIDAY_MISSING', message)
  }
}

export class InvalidCompensationRateError extends AppError {
  constructor(message: string, field?: string) {
    super('INVALID_COMPENSATION_RATE', message, fieldDetails(field, message))
  }
}

export class DuplicateCompensationRateError extends AppError {
  constructor(message: string) {
    super('DUPLICATE_COMPENSATION_RATE', message)
  }
}

export class CompensationRateNotFoundError extends AppError {
  constructor(message: string) {
    super('COMPENSATION_RATE_MISSING', message)
  }
}

export class ProtectedCompensationRateError extends AppError {
  readonly compensationRateId: number

  constructor(compensationRateId: number) {
    super(
      'PROTECTED_COMPENSATION_RATE',
      `Compensation rate ${compensationRateId} is protected and cannot be deleted; only OVERTIME_ALLOWANCE rates may be deleted`
    )
    this.compensationRateId = compensationRateId
  }
}

export class CalendarFeedNotConfiguredError extends AppError {
  constructor() {
    super(
      'CALENDAR_FEED_NOT_CONFIGURED',
      'No calendar feed URL is configured in the engineer profile'
    )
  }
}

export class InvalidCalendarFeedUrlError extends AppError {
  constructor(message: string, field?: string) {
    super('INVALID_CALENDAR_FEED_URL', message, fieldDetails(field, message))
  }
}

export class CalendarFeedAuthenticationError extends AppError {
  constructor(
    message = 'The calendar feed URL was rejected by the upstream server. Please check the URL in your profile.'
  ) {
    super('CALENDAR_FEED_AUTHENTICATION', message)
  }
}

export class CalendarFeedFetchError extends AppError {
  constructor(message: string, cause?: unknown) {
    super('CALENDAR_FEED_FETCH', message, { cause })
  }
}

export class CalendarFeedParseError extends AppError {
  constructor(message: string, cause?: unknown) {
    super('CALENDAR_FEED_PARSE', message, { cause })
  }
}

/**
 * The one addition a validation failure carries: the input a form has to point at. The problem detail
 * carried only the message, so it could not say which field it meant; the message stays as it was,
 * which is what a golden fixture compares. A failure that is not about one field passes none, and the
 * envelope omits `details`; one about several rows (a holiday set) builds its own list, as
 * `domain/holiday.ts` does.
 */
function fieldDetails(
  field: string | undefined,
  message: string
): { readonly details?: readonly FieldIssue[] } {
  return field === undefined ? {} : { details: [{ field, message }] }
}

import { describe, expect, it } from 'vitest'
import { AppError, ERROR_CODES, type ErrorCode } from '../../../src/contract/result'
import {
  CalendarFeedAuthenticationError,
  CalendarFeedFetchError,
  CalendarFeedNotConfiguredError,
  CalendarFeedParseError,
  CompensationRateNotFoundError,
  DuplicateCompensationRateError,
  HolidayAlreadyRegisteredError,
  HolidayDateOutOfPeriodError,
  HolidayNotFoundError,
  IncidentDuringWorkingHoursError,
  IncidentNotFoundError,
  IncidentOverlapError,
  InvalidCalendarFeedUrlError,
  InvalidCompensationRateError,
  InvalidHourlyRateError,
  InvalidIncidentError,
  InvalidOnCallPeriodError,
  InvalidPaginationError,
  InvalidProfileError,
  InvalidStandbyPercentageError,
  OnCallPeriodNotFoundError,
  OnCallPeriodOverlapError,
  ProfileAlreadyExistsError,
  ProfileNotFoundError,
  ProtectedCompensationRateError
} from '../../../src/main/domain/errors'

interface Case {
  readonly error: AppError
  readonly code: ErrorCode
  readonly message: string
}

/**
 * One row per domain refusal, each with the code and message it reports. A missing row means a refusal
 * the operation cannot report; a changed message means the golden fixtures quote something the
 * operation no longer says.
 */
const CASES: readonly Case[] = [
  {
    error: new ProfileAlreadyExistsError(),
    code: 'PROFILE_ALREADY_EXISTS',
    message: 'An engineer profile already exists'
  },
  {
    error: new ProfileAlreadyExistsError('An engineer profile already exists'),
    code: 'PROFILE_ALREADY_EXISTS',
    message: 'An engineer profile already exists'
  },
  {
    error: new ProfileNotFoundError(),
    code: 'PROFILE_MISSING',
    message: 'No engineer profile found to delete'
  },
  {
    error: new ProfileNotFoundError('EngineerProfile not found'),
    code: 'PROFILE_MISSING',
    message: 'EngineerProfile not found'
  },
  {
    error: new InvalidProfileError('At least one working day must be specified'),
    code: 'INVALID_PROFILE',
    message: 'At least one working day must be specified'
  },
  {
    error: new InvalidHourlyRateError(),
    code: 'INVALID_HOURLY_RATE',
    message: 'Hourly rate must be greater than 1'
  },
  {
    error: new InvalidStandbyPercentageError('must be between 0 and 100'),
    code: 'INVALID_STANDBY_PERCENTAGE',
    message: 'must be between 0 and 100'
  },
  {
    error: new InvalidOnCallPeriodError('endDateTime must be after startDateTime'),
    code: 'INVALID_ON_CALL_PERIOD',
    message: 'endDateTime must be after startDateTime'
  },
  {
    error: new OnCallPeriodNotFoundError(7),
    code: 'ON_CALL_PERIOD_MISSING',
    message: 'On-call period not found: 7'
  },
  {
    error: new OnCallPeriodOverlapError(),
    code: 'ON_CALL_PERIOD_OVERLAP',
    message: 'The requested period overlaps with an existing on-call period.'
  },
  {
    error: new InvalidPaginationError('Page size must be at least 1.'),
    code: 'INVALID_PAGINATION',
    message: 'Page size must be at least 1.'
  },
  {
    error: new InvalidIncidentError('name is required'),
    code: 'INVALID_INCIDENT',
    message: 'name is required'
  },
  {
    error: new IncidentNotFoundError(12),
    code: 'INCIDENT_MISSING',
    message: 'Incident not found: 12'
  },
  {
    error: new IncidentOverlapError(),
    code: 'INCIDENT_OVERLAP',
    message: 'Incident overlaps with an existing incident in the same on-call period'
  },
  {
    error: new IncidentDuringWorkingHoursError(),
    code: 'INCIDENT_DURING_WORKING_HOURS',
    message: 'All hours fall within working hours'
  },
  {
    error: new HolidayAlreadyRegisteredError(),
    code: 'HOLIDAY_ALREADY_REGISTERED',
    message: 'Holiday already registered for this date'
  },
  {
    error: new HolidayNotFoundError('Holiday not found: 2026-12-05'),
    code: 'HOLIDAY_MISSING',
    message: 'Holiday not found: 2026-12-05'
  },
  {
    // #492's refusal for a holiday dated outside its period.
    error: new HolidayDateOutOfPeriodError(
      'Holiday date must fall within the on-call period 2025-12-01 to 2025-12-08'
    ),
    code: 'HOLIDAY_DATE_OUT_OF_PERIOD',
    message: 'Holiday date must fall within the on-call period 2025-12-01 to 2025-12-08'
  },
  {
    error: new InvalidCompensationRateError('overtimeDayType is required'),
    code: 'INVALID_COMPENSATION_RATE',
    message: 'overtimeDayType is required'
  },
  {
    error: new DuplicateCompensationRateError('rate already exists'),
    code: 'DUPLICATE_COMPENSATION_RATE',
    message: 'rate already exists'
  },
  {
    error: new CompensationRateNotFoundError('No compensation rate found for: OVERTIME_BASE'),
    code: 'COMPENSATION_RATE_MISSING',
    message: 'No compensation rate found for: OVERTIME_BASE'
  },
  {
    error: new ProtectedCompensationRateError(3),
    code: 'PROTECTED_COMPENSATION_RATE',
    message:
      'Compensation rate 3 is protected and cannot be deleted; only OVERTIME_ALLOWANCE rates may be deleted'
  },
  {
    error: new CalendarFeedNotConfiguredError(),
    code: 'CALENDAR_FEED_NOT_CONFIGURED',
    message: 'No calendar feed URL is configured in the engineer profile'
  },
  {
    error: new InvalidCalendarFeedUrlError('Calendar feed URL must use HTTPS'),
    code: 'INVALID_CALENDAR_FEED_URL',
    message: 'Calendar feed URL must use HTTPS'
  },
  {
    error: new CalendarFeedAuthenticationError(),
    code: 'CALENDAR_FEED_AUTHENTICATION',
    message:
      'The calendar feed URL was rejected by the upstream server. Please check the URL in your profile.'
  },
  {
    error: new CalendarFeedFetchError('Calendar feed upstream returned HTTP 500'),
    code: 'CALENDAR_FEED_FETCH',
    message: 'Calendar feed upstream returned HTTP 500'
  },
  {
    error: new CalendarFeedParseError('Failed to parse calendar feed: bad VEVENT'),
    code: 'CALENDAR_FEED_PARSE',
    message: 'Failed to parse calendar feed: bad VEVENT'
  }
]

describe('domain errors', () => {
  it.each(CASES)('reports $code with its message', ({ error, code, message }) => {
    expect(error).toBeInstanceOf(AppError)
    expect(error.code).toBe(code)
    expect(error.message).toBe(message)
  })

  it('keeps the protected rate id it exposes', () => {
    expect(new ProtectedCompensationRateError(3).compensationRateId).toBe(3)
  })

  it('keeps the cause a parse failure carries', () => {
    const cause = new Error('unexpected end of file')

    expect(new CalendarFeedParseError('Failed to parse calendar feed', cause).cause).toBe(cause)
  })

  it('leaves no code unclaimed, and no domain failure without a code', () => {
    const boundary: readonly ErrorCode[] = ['VALIDATION_FAILED', 'INTERNAL']
    const claimed = new Set(CASES.map(({ code }) => code))

    expect(ERROR_CODES.filter((code) => !boundary.includes(code) && !claimed.has(code))).toEqual([])
    expect(new Set(ERROR_CODES).size).toBe(ERROR_CODES.length)
    expect(CASES.every(({ code }) => ERROR_CODES.includes(code))).toBe(true)
  })
})

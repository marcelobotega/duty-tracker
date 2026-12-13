import Decimal from 'decimal.js'
import type { DayOfWeek } from '../../contract/profile'
import { validateCalendarFeedUrl } from './calendar-feed-url'
import {
  InvalidHourlyRateError,
  InvalidProfileError,
  InvalidStandbyPercentageError
} from './errors'
import { compareLocalTimes, formatLocalTime, parseLocalTime } from './local-time'
import {
  PERCENTAGE_SCALE,
  MONEY_SCALE,
  formatDecimal,
  fromStoredDecimal,
  roundMoney,
  roundPercentage
} from './money'

/**
 * Validates profile input and resolves omitted values to the defaults or existing values.
 *
 * Profile creation also checks whether a profile already exists; that store-backed check belongs in
 * `usecase/profile.ts` after these field checks.
 */

/** The editable values of a profile, exactly as the boundary parsed them. */
export interface ProfileInput {
  readonly workingDays?: readonly DayOfWeek[] | null
  readonly workStartTime?: string | null
  readonly workEndTime?: string | null
  readonly hourlyRate?: string | null
  readonly standbyWeekdaySaturdayPercentage?: string | null
  readonly standbyWeekdaySundayHolidayPercentage?: string | null
  readonly calendarFeedUrl?: string | null
}

/** Fields that are present after profile input validation. */
export interface ValidatedProfileInput {
  readonly workingDays: readonly DayOfWeek[]
  /** `'HH:MM:SS'`, whatever form the payload used. */
  readonly workStartTime: string
  readonly workEndTime: string
  readonly hourlyRate: string | null
  readonly standbyWeekdaySaturdayPercentage: string | null
  readonly standbyWeekdaySundayHolidayPercentage: string | null
  readonly calendarFeedUrl: string | null
}

/** What a create or update writes, at the scale the columns keep. */
export interface ProfileValues {
  readonly workingDays: readonly DayOfWeek[]
  readonly workStartTime: string
  readonly workEndTime: string
  readonly hourlyRate: string
  readonly standbyWeekdaySaturdayPercentage: string
  readonly standbyWeekdaySundayHolidayPercentage: string
  readonly calendarFeedUrl: string | null
}

/**
 * Default hourly rate and standby percentages, in their stored decimal scales.
 */
export const DEFAULT_PROFILE_VALUES = {
  hourlyRate: '1.00',
  standbyWeekdaySaturdayPercentage: '0.06700',
  standbyWeekdaySundayHolidayPercentage: '0.08400'
} as const

const MINIMUM_HOURLY_RATE = new Decimal(1)

const MINIMUM_STANDBY_PERCENTAGE = new Decimal('0.001')

/**
 * Validates fields in a fixed order. A payload with several faults reports the first one reached,
 * which makes the field a caller sees predictable. The failure carries
 * the input's name (`details`), the addition that lets a form point at it.
 */
export function validateProfileInput(input: ProfileInput): ValidatedProfileInput {
  const workingDays = input.workingDays
  const start = input.workStartTime
  const end = input.workEndTime

  if (workingDays === undefined || workingDays === null || workingDays.length === 0) {
    throw new InvalidProfileError('At least one working day must be specified', 'workingDays')
  }

  if (
    start === undefined ||
    start === null ||
    end === undefined ||
    end === null ||
    // At time-of-day precision, a window that advances by
    // seconds is legal; comparing only to the minute would reject it.
    compareLocalTimes(parseLocalTime(end), parseLocalTime(start)) <= 0
  ) {
    throw new InvalidProfileError('workEndTime must be after workStartTime', 'workEndTime')
  }

  if (
    input.hourlyRate !== undefined &&
    input.hourlyRate !== null &&
    fromStoredDecimal(input.hourlyRate).lessThanOrEqualTo(MINIMUM_HOURLY_RATE)
  ) {
    throw new InvalidHourlyRateError(undefined, 'hourlyRate')
  }

  requireStandbyFloor(input.standbyWeekdaySaturdayPercentage, 'standbyWeekdaySaturdayPercentage')
  requireStandbyFloor(
    input.standbyWeekdaySundayHolidayPercentage,
    'standbyWeekdaySundayHolidayPercentage'
  )

  // Validate non-blank URLs after trimming; `resolveProfileValues` trims and clears the stored value.
  const calendarFeedUrl = input.calendarFeedUrl

  if (calendarFeedUrl !== null && calendarFeedUrl !== undefined && calendarFeedUrl.trim() !== '') {
    validateCalendarFeedUrl(calendarFeedUrl.trim())
  }

  return {
    workingDays: [...new Set(workingDays)],
    workStartTime: formatLocalTime(parseLocalTime(start), { withSeconds: true }),
    workEndTime: formatLocalTime(parseLocalTime(end), { withSeconds: true }),
    hourlyRate: input.hourlyRate ?? null,
    standbyWeekdaySaturdayPercentage: input.standbyWeekdaySaturdayPercentage ?? null,
    standbyWeekdaySundayHolidayPercentage: input.standbyWeekdaySundayHolidayPercentage ?? null,
    calendarFeedUrl: calendarFeedUrl ?? null
  }
}

/**
 * The values to store: a validated payload over the defaults, or over the row an update is
 * replacing for the three fields a request may omit.
 */
export function resolveProfileValues(
  input: ValidatedProfileInput,
  existing?: ProfileValues
): ProfileValues {
  return {
    workingDays: input.workingDays,
    workStartTime: input.workStartTime,
    workEndTime: input.workEndTime,
    hourlyRate: storedMoney(
      input.hourlyRate ?? existing?.hourlyRate ?? DEFAULT_PROFILE_VALUES.hourlyRate
    ),
    standbyWeekdaySaturdayPercentage: storedPercentage(
      input.standbyWeekdaySaturdayPercentage ??
        existing?.standbyWeekdaySaturdayPercentage ??
        DEFAULT_PROFILE_VALUES.standbyWeekdaySaturdayPercentage
    ),
    standbyWeekdaySundayHolidayPercentage: storedPercentage(
      input.standbyWeekdaySundayHolidayPercentage ??
        existing?.standbyWeekdaySundayHolidayPercentage ??
        DEFAULT_PROFILE_VALUES.standbyWeekdaySundayHolidayPercentage
    ),
    calendarFeedUrl: resolveCalendarFeedUrl(input.calendarFeedUrl, existing)
  }
}

function requireStandbyFloor(value: string | null | undefined, field: string): void {
  if (
    value !== undefined &&
    value !== null &&
    fromStoredDecimal(value).lessThan(MINIMUM_STANDBY_PERCENTAGE)
  ) {
    throw new InvalidStandbyPercentageError(`${field} must be at least 0.001 when provided`, field)
  }
}

/**
 * `resolveCalendarFeedUrl(requestValue, existingValue)`: a value the request omits keeps what the row
 * has, and a blank one clears it — the two use cases' rules, identical apart from create having no
 * existing row.
 */
function resolveCalendarFeedUrl(
  value: string | null,
  existing: ProfileValues | undefined
): string | null {
  if (value === null) {
    return existing?.calendarFeedUrl ?? null
  }

  const trimmed = value.trim()

  return trimmed === '' ? null : trimmed
}

/** Rounds a stored hourly rate to two decimal places. */
function storedMoney(text: string): string {
  return formatDecimal(roundMoney(fromStoredDecimal(text)), MONEY_SCALE)
}

/** Rounds a standby percentage to five decimal places. */
function storedPercentage(text: string): string {
  return formatDecimal(roundPercentage(fromStoredDecimal(text)), PERCENTAGE_SCALE)
}

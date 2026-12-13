import Decimal from 'decimal.js'
import type { OvertimeDayType, RateCategory } from '../../contract/compensation-rate'
import {
  DuplicateCompensationRateError,
  InvalidCompensationRateError
} from './errors'
import { compareLocalTimes, formatLocalTime, parseLocalTime } from './local-time'
import {
  RATE_PERCENTAGE_SCALE,
  formatDecimal,
  fromStoredDecimal,
  roundRatePercentage
} from './money'

/**
 * Rate input rules check fields in order, and keep two spellings — a
 * slot as `'HH:MM:SS'` in the column and `'HH:mm'` over the boundary, and a percentage at
 * `NUMERIC(10,4)`.
 *
 * The duplicate lookup needs the store, so it stays in `usecase/compensation-rate.ts`, after
 * these checks.
 */

/** The editable values of a create, as the boundary parsed them. */
export interface RateInput {
  readonly overtimeDayType?: OvertimeDayType | null
  readonly label: string
  readonly timeFrom?: string | null
  readonly timeTo?: string | null
  readonly percentage: string
}

/** Fields that are present after rate input validation. */
export interface ValidatedRateInput {
  readonly overtimeDayType: OvertimeDayType
  readonly label: string
  /** `'HH:mm'`, whatever form the payload used. */
  readonly timeFrom: string
  readonly timeTo: string
  /** The exact decimal at the column's scale: `'62.5000'`. */
  readonly percentage: string
}

/** The largest value `NUMERIC(10,4)` holds: ten digits, four of them after the point. */
const MAX_RATE_PERCENTAGE = new Decimal(1_000_000)

/** Validates a new rate, checking required fields first. */
export function validateRateInput(input: RateInput): ValidatedRateInput {
  if (input.overtimeDayType === undefined || input.overtimeDayType === null) {
    throw new InvalidCompensationRateError('overtimeDayType is required', 'overtimeDayType')
  }

  if (
    input.timeFrom === undefined ||
    input.timeFrom === null ||
    input.timeTo === undefined ||
    input.timeTo === null
  ) {
    throw new InvalidCompensationRateError(
      'timeFrom and timeTo are required',
      'timeFrom'
    )
  }

  return {
    overtimeDayType: input.overtimeDayType,
    label: input.label,
    timeFrom: boundarySlot(input.timeFrom),
    timeTo: boundarySlot(input.timeTo),
    percentage: ratePercentage(input.percentage)
  }
}

/**
 * A percentage may be zero but not negative. The boundary's `decimalString` already refuses a sign,
 * so this also protects callers inside the app.
 */
export function validateRatePercentage(text: string): string {
  if (fromStoredDecimal(text).isNegative()) {
    throw new InvalidCompensationRateError('percentage must be >= 0', 'percentage')
  }

  return ratePercentage(text)
}

/**
 * Rounds a percentage to four decimal places and enforces the supported range of less than one
 * million.
 *
 * The range check runs on the rounded value, because `999999.99995` rounds to one million and is
 * therefore out of range.
 */
export function ratePercentage(text: string): string {
  const rounded = roundRatePercentage(fromStoredDecimal(text))

  if (rounded.abs().greaterThanOrEqualTo(MAX_RATE_PERCENTAGE)) {
    throw new InvalidCompensationRateError(
      'percentage must be less than 1000000',
      'percentage'
    )
  }

  return formatDecimal(rounded, RATE_PERCENTAGE_SCALE)
}

/** A slot in the text the column holds: `'22:30'` becomes `'22:30:00'`. */
export function storedSlot(text: string): string {
  return formatLocalTime(parseLocalTime(text), { withSeconds: true })
}

/**
 * A slot in the text the boundary carries: the column's `'22:30:00'` and a request's `'22:30'` both
 * become `'22:30'`, the boundary's minute-precision form.
 */
export function boundarySlot(text: string): string {
  return formatLocalTime(parseLocalTime(text))
}

/**
 * Whether a stored row is the slot a payload names. The column's `'18:00:00'` and a request's
 * `'18:00'` are the same slot; comparing the raw text would miss the duplicate.
 */
export function isSameSlot(
  row: { readonly timeFrom: string | null; readonly timeTo: string | null },
  from: string,
  to: string
): boolean {
  return (
    row.timeFrom !== null &&
    row.timeTo !== null &&
    compareLocalTimes(parseLocalTime(row.timeFrom), parseLocalTime(from)) === 0 &&
    compareLocalTimes(parseLocalTime(row.timeTo), parseLocalTime(to)) === 0
  )
}

/**
 * Formats the duplicate-rate message with minute-precision slot boundaries.
 */
export function duplicateRateError(
  overtimeDayType: OvertimeDayType,
  timeFrom: string,
  timeTo: string
): DuplicateCompensationRateError {
  return new DuplicateCompensationRateError(
    `An OVERTIME_ALLOWANCE rate already exists for overtimeDayType=${overtimeDayType}` +
      ` timeFrom=${boundarySlot(timeFrom)} timeTo=${boundarySlot(timeTo)}`
  )
}

/** The category assigned to every newly created allowance slot. */
export const CREATED_RATE_CATEGORY: RateCategory = 'OVERTIME_ALLOWANCE'

import { z } from 'zod'

/**
 * The text formats the store keeps and the contract promises, in one place because every schema
 * shares them: money and percentages at their stored scale, times as `'HH:MM:SS'`, timestamps as
 * Europe/Amsterdam wall clock, dates as `'YYYY-MM-DD'`. The rate table's slot boundaries are the one
 * shorter form (`'HH:mm'`, declared in `compensation-rate.ts`), because that table is edited in
 * minutes; everything else keeps the seconds its column keeps.
 *
 * None of these parse anything. Turning `'1.00'` into money is the domain's job (`domain/money.ts`),
 * and these schemas only say what the boundary will carry. They check the shape *and* the value:
 * `'2026-02-30T10:00'` matches the shape and names a day that never existed, so it is refused here,
 * where the answer is `VALIDATION_FAILED` with the field path, rather than in a parser that can only
 * throw a `RangeError` the boundary reports as `INTERNAL`.
 *
 * The calendar rule is restated rather than imported: the renderer compiles against this directory
 * and must not pull `src/main/domain` into its program, so the leap year costs ten lines instead of a
 * crossing. `domain/local-date.ts` is where the arithmetic lives.
 */

const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const

/** An exact decimal, never a float: `'1.00'`, `'0.06700'`, `'100.0000'`. */
export const decimalString = z.string().regex(/^\d+\.\d+$/, 'Expected an exact decimal, such as 1.00')

/** A stored time of day: `'09:00:00'`. */
export const timeOfDay = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/, 'Expected HH:MM:SS')

/** A stored timestamp: `'2025-12-01T14:00'`, Amsterdam wall clock, to the minute. */
export const wallClockTimestamp = textFormat(
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/,
  'Expected a wall-clock YYYY-MM-DDTHH:MM',
  isExistingWallClock,
  'Expected a date and a time of day that exist'
)

/** A stored calendar day: `'2025-12-01'`. */
export const localDateString = textFormat(
  /^\d{4}-\d{2}-\d{2}$/,
  'Expected YYYY-MM-DD',
  isExistingDate,
  'Expected a day that exists'
)

/**
 * A timestamp as an operation answers with it: `'2025-12-01T14:00:00'`, seconds included. The store
 * keeps the same value to the minute — `domain/api-timestamp.ts` is the one place that bridges the
 * two — and a fraction survives when the stored value had one.
 */
export const apiTimestamp = textFormat(
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?$/,
  'Expected a wall-clock YYYY-MM-DDTHH:MM:SS',
  isExistingWallClock,
  'Expected a date and a time of day that exist'
)

/**
 * A string that has the shape and names a value that exists. One issue per field, not two: a
 * malformed value fails the shape test and never reaches the calendar one, so a form gets one
 * message about the input it has to fix.
 */
function textFormat(
  shape: RegExp,
  shapeMessage: string,
  value: (text: string) => boolean,
  valueMessage: string
): z.ZodString {
  return z.string().superRefine((text, context) => {
    if (!shape.test(text)) {
      context.addIssue({ code: 'custom', message: shapeMessage })

      return
    }

    if (!value(text)) {
      context.addIssue({ code: 'custom', message: valueMessage })
    }
  })
}

/** `2026-02-29` is only a day in a leap year; `1900-02-29` never is. */
function isExistingDate(text: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text)

  return match !== null && exists(Number(match[1]), Number(match[2]), Number(match[3]))
}

/** The same, with a time of day that the clock actually shows: no `24:00` and no `12:60`. */
function isExistingWallClock(text: string): boolean {
  const match =
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?$/.exec(text)

  if (match === null) {
    return false
  }

  return (
    exists(Number(match[1]), Number(match[2]), Number(match[3])) &&
    Number(match[4]) < 24 &&
    Number(match[5]) < 60 &&
    Number(match[6] ?? 0) < 60
  )
}

function exists(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1) {
    return false
  }

  const length = month === 2 && isLeapYear(year) ? 29 : DAYS_IN_MONTH[month - 1]

  return day <= length
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
}

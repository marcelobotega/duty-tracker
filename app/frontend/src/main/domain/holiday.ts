import type { FieldIssue } from '~/contract/result'
import { HolidayAlreadyRegisteredError, HolidayDateOutOfPeriodError } from './errors'
import {
  compareLocalDates,
  formatLocalDate,
  parseLocalDate,
  type LocalDate
} from './local-date'

/**
 * What a screen may submit as a period's holiday set: a date and name, with the date in the store's
 * text format (`'YYYY-MM-DD'`). The boundary has already checked the shape and that the
 * day exists; these are the rules that need the period to decide.
 */
export interface HolidayInput {
  readonly date: string
  readonly name: string
}

/** The period a holiday has to fall in, as the calendar days its timestamps name. */
export interface HolidayRange {
  readonly start: LocalDate
  readonly end: LocalDate
}

/**
 * Validates a complete holiday set. The range and duplicate checks apply to the list because the
 * screen edits the set rather than one row at a time.
 *
 * The range is inclusive at both ends: a period runs from
 * one handover to the next, so its end date is half inside it, and the handover fixture stores a
 * holiday on exactly that day. Comparing timestamps instead of dates would refuse it.
 *
 * Both refusals carry field paths (`holidays.<index>.date`) so the screen can show each message on
 * the row that has to change.
 *
 * The order is deliberate. A date outside the range is wrong wherever it sits, while a repeat is
 * only wrong once the first row is a holiday the period can hold; and one `Result` carries one code,
 * so the two rules cannot answer together.
 */
export function validateHolidays(holidays: readonly HolidayInput[], range: HolidayRange): void {
  const dates = holidays.map((holiday) => parseLocalDate(holiday.date))
  const message = formatRange(range)

  const outside = dates.flatMap((date, index) =>
    compareLocalDates(date, range.start) < 0 || compareLocalDates(date, range.end) > 0
      ? [dateIssue(index, message)]
      : []
  )

  if (outside.length > 0) {
    throw new HolidayDateOutOfPeriodError(message, outside)
  }

  const seen = new Set<string>()
  const repeated: FieldIssue[] = []

  for (const [index, date] of dates.entries()) {
    const day = formatLocalDate(date)

    if (seen.has(day)) {
      repeated.push(dateIssue(index, 'Holiday already registered for this date'))
    }

    seen.add(day)
  }

  if (repeated.length > 0) {
    throw new HolidayAlreadyRegisteredError(repeated)
  }
}

function dateIssue(index: number, message: string): FieldIssue {
  return { field: `holidays.${index}.date`, message }
}

function formatRange({ start, end }: HolidayRange): string {
  return `Holiday date must fall within the on-call period ${formatLocalDate(start)} to ${formatLocalDate(end)}`
}

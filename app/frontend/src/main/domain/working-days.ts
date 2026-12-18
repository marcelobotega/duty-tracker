import { DAYS_OF_WEEK, type DayOfWeek } from '~/contract/profile'

/**
 * `workingDays` crosses the boundary as day names in any order. Duplicate names collapse, and input
 * order has no meaning. Two orders leave this module, and they differ on purpose:
 *
 * - the column is an alphabetical CSV (`'FRIDAY,MONDAY,…'`);
 * - the response is calendar order (`'MONDAY,…,SUNDAY'`).
 *
 * Reading the column back in calendar order would preserve the seed's `'FRIDAY,MONDAY,…'` order,
 * which is why the response ordering is explicit.
 */

/** The column's text as the set of days it means. An unknown name is a corrupt row, not a day. */
export function parseWorkingDays(column: string): DayOfWeek[] {
  return column
    .split(',')
    .filter((name) => name !== '')
    .map(toDayOfWeek)
}

/**
 * The column's text for a set of days: unique and alphabetically sorted. The compare function
 * spells out the default lexicographic order instead of depending on it implicitly.
 */
export function storeWorkingDays(days: readonly DayOfWeek[]): string {
  return [...new Set(days)].sort(compareText).join(',')
}

/** Lexicographic order by UTF-16 code unit: the default `sort()` order, spelled out. */
function compareText(left: string, right: string): number {
  return (left < right ? -1 : 0) + (left > right ? 1 : 0)
}

/** The response's order: unique, Monday first. */
export function calendarOrder(days: readonly DayOfWeek[]): DayOfWeek[] {
  return [...new Set(days)].sort((left, right) => value(left) - value(right))
}

function value(day: DayOfWeek): number {
  return DAYS_OF_WEEK.indexOf(day) + 1
}

function toDayOfWeek(name: string): DayOfWeek {
  const day = DAYS_OF_WEEK.find((candidate) => candidate === name)

  if (day === undefined) {
    throw new RangeError(`not a day of the week: ${JSON.stringify(name)}`)
  }

  return day
}

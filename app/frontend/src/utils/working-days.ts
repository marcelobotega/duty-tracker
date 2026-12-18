import type { DayOfWeek } from '~/contract/profile'

/**
 * The day-set toggle both profile forms share: a working day in or out, with no order to preserve — the
 * column keeps the alphabetical CSV and the response the calendar order (`domain/working-days.ts`). The
 * first-run step and `/settings/profile` edit different fields, but they toggle the same set.
 */
export function toggleWorkingDay(days: readonly DayOfWeek[], day: DayOfWeek): DayOfWeek[] {
  return days.includes(day) ? days.filter((selected) => selected !== day) : [...days, day]
}

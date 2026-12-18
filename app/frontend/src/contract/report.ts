import { z } from 'zod'
import { onCallDayEntrySchema } from './earnings'
import { holidaySchema } from './on-call-period'
import { apiTimestamp, decimalString, localDateString } from './values'

/**
 * The MyHR report contract carries the whole period: standby lines, holidays, and overtime lines
 * grouped the way the sheet expects them.
 *
 * Grouping happens in the main process, not on the screen. The contract preserves both the aggregate
 * and the order in which lines were produced.
 */

/**
 * Every segment that shares a date, an option, and an allowance
 * percentage, summed and named by the incidents that contributed to it.
 *
 * `hours` is the sum of the already-rounded per-segment hours, never a re-rounding of the merged
 * total — two half-hour segments claim two hours, not one.
 */
export const groupedOvertimeEntrySchema = z.object({
  /** `'YYYY-MM-DD'`, the day the segments started on. */
  date: localDateString,
  /** False on the base line, true on the allowance line it prices. */
  isAllowanceEntry: z.boolean(),
  /** Set on an allowance line at the rate column's scale, `'50.0000'`; null on the base line. */
  allowancePercentage: decimalString.nullable(),
  /** The summed hours at scale 4: `'3.0000'`. */
  hours: decimalString,
  /** The incidents contributing to the line, in the order their segments arrived, each once. */
  incidentIds: z.array(z.int())
})

export type GroupedOvertimeEntry = z.infer<typeof groupedOvertimeEntrySchema>

/** The whole period's report. */
export const onCallPeriodReportSchema = z.object({
  periodId: z.int(),
  /** `'YYYY-MM-DDTHH:MM:SS'`: formatted from the store's minute-precision value. */
  periodStart: apiTimestamp,
  periodEnd: apiTimestamp,
  /** Number of incidents in the period, equal to `incidentIds.length`. */
  incidentCount: z.int(),
  incidentIds: z.array(z.int()),
  holidays: z.array(holidaySchema),
  /** One entry per date, exactly as `onCallPeriods:calculate` answers them. */
  standbyLines: z.array(onCallDayEntrySchema),
  /** The grouped MyHR overtime lines: base lines and allowance lines, in first-seen order. */
  overtimeLines: z.array(groupedOvertimeEntrySchema)
})

export type OnCallPeriodReport = z.infer<typeof onCallPeriodReportSchema>

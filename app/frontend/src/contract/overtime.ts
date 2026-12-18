import { z } from 'zod'
import { decimalString, localDateString, timeOfDay } from './values'

/**
 * The contract shape for an incident's overtime calculation.
 *
 * Decimal values are strings at their stored scales, and times include seconds: hours are `'1.0000'`,
 * the allowance percentage is `'50.0000'` and the
 * times `'04:00:00'`. Every null is a field the other kind of line owns: a base line has the hours,
 * an allowance line has the same hours and its percentage.
 */

/** One base or allowance line of an incident's overtime. */
export const overtimeEntrySchema = z.object({
  incidentId: z.int(),
  /** Set on a base line: the claimed hours at scale 4, never zero. */
  overtimeHours: decimalString.nullable(),
  /** Set on an allowance line: the same hours the base line claimed, at scale 4. */
  allowanceHours: decimalString.nullable(),
  /** Set on an allowance line: the slot's percentage at the column's scale, `'50.0000'`. */
  allowancePercentage: decimalString.nullable(),
  /** `'YYYY-MM-DD'`, which moves past midnight while the day type does not. */
  date: localDateString,
  /** `'HH:MM:SS'`. */
  timeFrom: timeOfDay,
  timeTo: timeOfDay,
  /** True on the allowance line, false on the base line it prices. */
  isAllowanceEntry: z.boolean()
})

export type OvertimeEntry = z.infer<typeof overtimeEntrySchema>

/** One incident's overtime lines, in calculation order, with the summary sentence they add up to. */
export const overtimeEntriesSchema = z.object({
  incidentId: z.int(),
  /** The claimed base hours, then one figure per allowance percentage, highest first (`'2h overtime + 2h 50% allowance'`) — the same sentence an earnings incident line carries. */
  hoursSummary: z.string(),
  entries: z.array(overtimeEntrySchema)
})

export type OvertimeEntries = z.infer<typeof overtimeEntriesSchema>

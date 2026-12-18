import { z } from 'zod'
import { apiTimestamp, decimalString, localDateString } from './values'

/**
 * Contract shapes for daily standby entries, earnings lines, and period totals.
 *
 * Every decimal is the stored text at its own scale — hours at `NUMERIC(10,4)` (`'15.0000'`), money
 * at two decimals (`'16.08'`) — because the fixtures compare the strings and a float would print
 * `15` instead of `15.0000`.
 */

/** `StandbyRateType`: which of the profile's two standby percentages a day earns. */
export const standbyRateTypeSchema = z.enum(['WEEKDAY_SATURDAY', 'SUNDAY_HOLIDAY'])

export type StandbyRateType = z.infer<typeof standbyRateTypeSchema>

/** One date of a period, with its claimable standby hours. */
export const onCallDayEntrySchema = z.object({
  /** `'YYYY-MM-DD'`. */
  date: localDateString,
  /** `'Monday'` …, or `'Holiday'` when the date is a stored holiday. */
  dayLabel: z.string(),
  /** Standby hours at scale 4: `'7.0000'`, `'14.8333'`. */
  hours: decimalString,
  rateType: standbyRateTypeSchema,
  /** True when the working day's 15-hour cap shortened the day. */
  capped: z.boolean()
})

export type OnCallDayEntry = z.infer<typeof onCallDayEntrySchema>

/** Every date of the period, in date order. */
export const onCallDayEntriesSchema = z.object({
  periodId: z.int(),
  entries: z.array(onCallDayEntrySchema)
})

export type OnCallDayEntries = z.infer<typeof onCallDayEntriesSchema>

/** One day's hours priced at one of the two standby percentages. */
export const standbyEarningLineSchema = z.object({
  /** `'YYYY-MM-DD'`. */
  date: localDateString,
  /** `'Monday'` …, or `'Holiday'`. */
  dayLabel: z.string(),
  /** The MyHR option's label: `'On-call Monday–Saturday'` or `'On-call Sunday / Holiday'`. */
  compensationLabel: z.string(),
  /** Standby hours at scale 4, exactly as the day entry reported them. */
  hours: decimalString,
  /** Money at scale 2: `'7.50'`. */
  amount: decimalString,
  capped: z.boolean()
})

export type StandbyEarningLine = z.infer<typeof standbyEarningLineSchema>

/**
 * One incident's overtime, priced. An incident wholly inside working
 * hours earns nothing and is absent, because the calculation refuses it rather than pricing zero.
 */
export const incidentEarningLineSchema = z.object({
  incidentId: z.int(),
  incidentName: z.string(),
  /** Summary of the overtime and allowance hours, such as `'2h overtime + 2h 50% allowance'`. */
  hoursSummary: z.string(),
  /** Money at scale 2: `'30.00'`. */
  subtotal: decimalString
})

export type IncidentEarningLine = z.infer<typeof incidentEarningLineSchema>

/** Earnings totals for one period. */
export const earningsSchema = z.object({
  periodId: z.int(),
  /** `'YYYY-MM-DDTHH:MM:SS'`: formatted from the store's minute-precision value. */
  periodStart: apiTimestamp,
  periodEnd: apiTimestamp,
  standbyLines: z.array(standbyEarningLineSchema),
  incidentLines: z.array(incidentEarningLineSchema),
  /** Standby plus incidents, at scale 2. */
  grandTotal: decimalString
})

export type Earnings = z.infer<typeof earningsSchema>

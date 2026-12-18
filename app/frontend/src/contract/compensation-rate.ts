import { z } from 'zod'
import { decimalString } from './values'

/**
 * The compensation-rate table shape shared by the main process, preload, and renderer.
 *
 * The API and store use two spellings for times:
 *
 * - a slot boundary is `HH:mm`; the store keeps `HH:MM:SS`, and the settings screen edits whole
 *   minutes. Stored slots with non-zero seconds cannot be represented by this boundary shape.
 * - a percentage is the exact decimal its column keeps (`50.0000`), never a number.
 */

/** Rate category values stored in the database. */
export const RATE_CATEGORIES = [
  'ONCALL_WEEKDAY_SATURDAY',
  'ONCALL_SUNDAY_HOLIDAY',
  'OVERTIME_BASE',
  'OVERTIME_ALLOWANCE'
] as const

export type RateCategory = (typeof RATE_CATEGORIES)[number]

/** The `OvertimeDayType` names; the three base rates have no day type at all. */
export const OVERTIME_DAY_TYPES = ['WEEKDAY', 'SATURDAY', 'SUNDAY_HOLIDAY'] as const

export type OvertimeDayType = (typeof OVERTIME_DAY_TYPES)[number]

/** A slot boundary: `'00:00'`, `'22:45'`. Whole minutes, as every seeded row is. */
export const slotTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Expected HH:mm')

export const compensationRateSchema = z.object({
  id: z.int(),
  rateCategory: z.enum(RATE_CATEGORIES),
  /** `null` on the three base rates, which cover the whole day. */
  overtimeDayType: z.enum(OVERTIME_DAY_TYPES).nullable(),
  label: z.string(),
  /** `null` on the base rates; a slot boundary on every allowance row. */
  timeFrom: slotTime.nullable(),
  timeTo: slotTime.nullable(),
  /** The exact decimal at the column's scale, `NUMERIC(10,4)`: `50.0000`. */
  percentage: decimalString
})

export type CompensationRate = z.infer<typeof compensationRateSchema>

/** One page of rates plus its pagination metadata. */
export const compensationRateListSchema = z.object({
  content: z.array(compensationRateSchema),
  /** Zero-based page number. */
  page: z.int().min(0),
  size: z.int().min(1),
  totalElements: z.int().min(0),
  /** `0` for an empty table, as `Page.getTotalPages()` answers. */
  totalPages: z.int().min(0)
})

export type CompensationRateList = z.infer<typeof compensationRateListSchema>

/**
 * Input accepted by `compensationRates:create`. The category is not a field because a create always
 * adds an `OVERTIME_ALLOWANCE` slot.
 *
 * `overtimeDayType` and the two times are nullable in the boundary schema so the domain validator can
 * report field-specific refusals. The label and percentage are required here.
 */
export const compensationRateInputSchema = z.object({
  overtimeDayType: z.enum(OVERTIME_DAY_TYPES).nullish(),
  label: z.string(),
  timeFrom: slotTime.nullish(),
  timeTo: slotTime.nullish(),
  percentage: decimalString
})

export type CompensationRateInput = z.infer<typeof compensationRateInputSchema>

/**
 * Input accepted by `compensationRates:update`, including the id from the path. Only the label and
 * percentage are editable; category, day type, and time window identify the slot.
 */
export const compensationRateEditSchema = z.object({
  id: z.int(),
  label: z.string(),
  percentage: decimalString
})

export type CompensationRateEdit = z.infer<typeof compensationRateEditSchema>

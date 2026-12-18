import { z } from 'zod'
import { apiTimestamp, localDateString } from './values'

/**
 * The on-call period and holiday shapes shared by the main process, preload, and renderer.
 *
 * A period carries its holidays and never its incidents: the incidents arrive with #493 and have
 * their own screens.
 */

/** A calendar day and its label. */
export const holidaySchema = z.object({
  /** `'YYYY-MM-DD'`. */
  date: localDateString,
  name: z.string()
})

export type Holiday = z.infer<typeof holidaySchema>

export const onCallPeriodSchema = z.object({
  id: z.int(),
  /** `'YYYY-MM-DDTHH:MM:SS'`: formatted from the store's minute-precision value. */
  startDateTime: apiTimestamp,
  endDateTime: apiTimestamp,
  holidays: z.array(holidaySchema),
  /** When the row was written, at the store's minute precision. */
  createdAt: apiTimestamp
})

export type OnCallPeriod = z.infer<typeof onCallPeriodSchema>

/** One page of periods plus its pagination metadata. */
export const onCallPeriodListSchema = z.object({
  content: z.array(onCallPeriodSchema),
  /** Zero-based page number. */
  page: z.int().min(0),
  size: z.int().min(1),
  totalElements: z.int().min(0),
  /** `0` for an empty table, as `Page.getTotalPages()` answers. */
  totalPages: z.int().min(0)
})

export type OnCallPeriodList = z.infer<typeof onCallPeriodListSchema>

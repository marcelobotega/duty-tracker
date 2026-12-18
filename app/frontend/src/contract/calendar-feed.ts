import { z } from 'zod'
import { apiTimestamp } from './values'

/**
 * The events an ICS feed proposes, split into upcoming and past events.
 *
 * Timestamps are Europe/Amsterdam wall-clock text with seconds. These values are not stored, so the
 * preview does not use the store's minute precision (`domain/calendar-feed.ts`).
 */
export const calendarFeedEventSchema = z.object({
  startDateTime: apiTimestamp,
  endDateTime: apiTimestamp,
  summary: z.string()
})

export type CalendarFeedEvent = z.infer<typeof calendarFeedEventSchema>

export interface CalendarFeedPreview {
  readonly upcoming: readonly CalendarFeedEvent[]
  readonly past: readonly CalendarFeedEvent[]
}

export const calendarFeedPreviewSchema: z.ZodType<CalendarFeedPreview> = z.object({
  // Upcoming is soonest-first; past is most-recent-first. Each list is limited to one hundred.
  upcoming: z.array(calendarFeedEventSchema),
  past: z.array(calendarFeedEventSchema)
})

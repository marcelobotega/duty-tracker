import { z } from 'zod'
import { wallClockTimestamp } from './values'

/**
 * What the window knows about the first run (#504).
 *
 * `completedAt` is when the wizard was finished or skipped — metadata, never a rule. `completed` is
 * the answer the shell acts on, and it is not the same thing as the record existing: a store that
 * already holds history keeps answering `completed`, because a first-run flow must not appear in front
 * of an app someone has been using since before this screen existed.
 */
export const setupStatusSchema = z.object({
  /** `'YYYY-MM-DDTHH:MM'`, Amsterdam wall clock, or `null` when the wizard never ran. */
  completedAt: wallClockTimestamp.nullable(),
  completed: z.boolean()
})

export type SetupStatus = z.infer<typeof setupStatusSchema>

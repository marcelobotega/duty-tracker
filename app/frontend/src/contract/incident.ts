import { z } from 'zod'
import { pageQueryShape } from './pagination'
import { apiTimestamp, wallClockTimestamp } from './values'

/**
 * An incident and its paginated list shape, shared by the main process, preload, and renderer.
 *
 * An incident never carries its period's holidays, and a period never carries its incidents: the two
 * are separate operations, as they were separate endpoints. Timestamps leave in the API's own text
 * (seconds written), because the store keeps the minute and this is the boundary where the two
 * forms meet (`domain/api-timestamp.ts`).
 */

/** One incident, with the period it was logged against. */
export const incidentSchema = z.object({
  id: z.int(),
  onCallPeriodId: z.int(),
  name: z.string(),
  /** `'YYYY-MM-DDTHH:MM:SS'`: formatted from the store's minute-precision value. */
  startDateTime: apiTimestamp,
  endDateTime: apiTimestamp,
  /** When the row was written, at the store's minute precision. */
  createdAt: apiTimestamp
})

export type Incident = z.infer<typeof incidentSchema>

/** One page of incidents plus its pagination metadata. */
export const incidentListSchema = z.object({
  content: z.array(incidentSchema),
  /** Zero-based page number. */
  page: z.int().min(0),
  size: z.int().min(1),
  totalElements: z.int().min(0),
  /** `0` for an empty table, as `Page.getTotalPages()` answers. */
  totalPages: z.int().min(0)
})

export type IncidentList = z.infer<typeof incidentListSchema>

/**
 * Input accepted by `incidents:log`.
 *
 * Both dates and the name are required strings. A missing name is a boundary validation failure,
 * while a blank name is rejected by the domain rule as `name is required`.
 *
 * The timestamps are whole minutes, matching the store's text representation.
 */
export const incidentLogSchema = z.object({
  onCallPeriodId: z.int(),
  name: z.string(),
  startDateTime: wallClockTimestamp,
  endDateTime: wallClockTimestamp
})

export type IncidentLogInput = z.infer<typeof incidentLogSchema>

/**
 * Input accepted by `incidents:update`, including the id from the path. The period is not editable:
 * an incident cannot move between periods.
 */
export const incidentEditSchema = z.object({
  id: z.int(),
  name: z.string(),
  startDateTime: wallClockTimestamp,
  endDateTime: wallClockTimestamp
})

export type IncidentEdit = z.infer<typeof incidentEditSchema>

/**
 * The list query: shared pagination fields and an optional `onCallPeriodId` filter, which is
 * optional and, when absent, lists every incident in the store.
 */
export const incidentListQuerySchema = z
  .object({
    onCallPeriodId: z.int().nullish(),
    ...pageQueryShape
  })
  .default({})

export type IncidentListQuery = z.infer<typeof incidentListQuerySchema>

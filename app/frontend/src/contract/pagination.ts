import { z } from 'zod'

/**
 * The three fields as a shape, so a list that takes an extra query parameter (the incident list's
 * `onCallPeriodId`) spreads these rather than restating the bounds: one page size, one spelling.
 */
export const pageQueryShape = {
  page: z.int().min(0).optional(),
  size: z.int().min(1).max(100).optional(),
  sort: z.string().optional()
} as const

/**
 * The query every paginated operation takes: `page` and `size` with
 * the binding's bounds (`page >= 0`, `1 <= size <= 100`), and `sort` as the free text
 * parsed by `toPageRequest`.
 *
 * The defaults live in the use cases, not here, so each table's whitelist and page size stay in one
 * place (`usecase/pagination.ts` parses them for each list operation).
 */
export const pageQuerySchema = z.object(pageQueryShape).default({})

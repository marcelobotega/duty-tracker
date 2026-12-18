import type { QueryCache } from '@pinia/colada'
import { QUERY_KEYS } from '~/queries/keys'

/**
 * The cached calculations a price change makes stale: a period's day entries and earnings, its MyHR
 * report, and each incident's overtime. The profile's window and working days and the allowance
 * percentages are both inputs to them, so both settings screens call this one rule — a fourth
 * calculation key is then one edit, not two.
 *
 * A query on screen refetches; the rest are marked stale for their next reader.
 */
export function invalidateCalculations(queryCache: QueryCache): void {
  for (const key of [
    QUERY_KEYS.earnings.root(),
    QUERY_KEYS.onCallPeriodReport.root(),
    QUERY_KEYS.incidents.root()
  ]) {
    void queryCache.invalidateQueries({ key })
  }
}

import type { QueryCache } from '@pinia/colada'
import { QUERY_KEYS } from '~/queries/keys'

/**
 * The cached reads a write that replaces the whole store leaves stale: the data import writes all five
 * tables (#498) and the first-run reset empties them (#504). A narrower rule would leave a screen showing
 * rows that are no longer there.
 *
 * The list is the key tree's, minus the two entries that are not store data: the clock is the business
 * time, and the setup status is the answer the caller has just written. A resource added to `keys.ts` is
 * therefore covered here the day it lands.
 */
const NOT_STORE_DATA: ReadonlySet<unknown> = new Set([QUERY_KEYS.clock, QUERY_KEYS.setup])

export function invalidateStoreReads(queryCache: QueryCache): void {
  for (const resource of Object.values(QUERY_KEYS)) {
    if (NOT_STORE_DATA.has(resource)) {
      continue
    }

    void queryCache.invalidateQueries({ key: resource.root() })
  }
}

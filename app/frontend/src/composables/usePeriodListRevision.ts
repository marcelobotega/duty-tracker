import { ref, type Ref } from 'vue'

/**
 * The signal a period write sends to any mounted ledger (#609). A paged list owns its accumulated
 * pages (`useInfiniteList`), so Colada's cache invalidation does not move it; a write that removes
 * or reshapes a row has to tell the list to start again from the first page.
 *
 * Module state because the writer and the reader need not be related: the period sheet deletes from
 * above the ledger, and the ledger is the component that must reload.
 */
const revision = ref(0)

export function usePeriodListRevision(): Ref<number> {
  return revision
}

/** Bumped after a period write lands; `useOnCallPeriods` resets itself on every change. */
export function periodListChanged(): void {
  revision.value++
}

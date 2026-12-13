import { computed, onBeforeUnmount, onMounted, ref, watch, type Ref } from 'vue'
import type { Page } from '~/types/page'

export interface UseInfiniteListOptions<Item> {
  fetchPage: (page: number, size: number) => Promise<Page<Item>>
  size?: number
  getKey?: (item: Item) => number | string
}

export interface UseInfiniteListResult<Item> {
  items: Ref<Item[]>
  pending: Ref<boolean>
  error: Ref<Error | null>
  hasMore: Ref<boolean>
  /**
   * True once a first page has landed; unlike `initialized` it survives a reload, so a screen can
   * tell its first load from the one a sort or a write starts.
   */
  hasLoaded: Ref<boolean>
  loadNext: () => Promise<void>
  reset: () => void
  sentinelRef: Ref<HTMLElement | null>
}

/**
 * Pages a list operation into an infinite list. Colada owns single queries; a list that accumulates
 * pages owns its own state, which is why this composable exists instead of a cached query.
 */
export function useInfiniteList<Item>(
  options: UseInfiniteListOptions<Item>
): UseInfiniteListResult<Item> {
  const size = options.size ?? 20
  const getKey = options.getKey ?? ((item: Item) => (item as unknown as { id: number }).id)

  const items = ref<Item[]>([]) as Ref<Item[]>
  const totalPages = ref(0)
  const loadedPages = ref(0)
  const pending = ref(false)
  const error = ref<Error | null>(null)
  const initialized = ref(false)
  const hasLoaded = ref(false)
  const sentinelRef = ref<HTMLElement | null>(null)

  // Monotonic counter that identifies the current "logical" list. Every reset, filter change, or
  // removal bumps it so that responses arriving from a superseded request are discarded instead of
  // corrupting the visible list.
  let requestGeneration = 0
  // Generation of the request currently in flight, or -1 when idle.
  let inFlightGeneration = -1
  // Set when a newer-generation loadNext is blocked by an in-flight older request, so a single
  // reload is fired once the in-flight request settles.
  let reloadQueued = false
  // The deferred a caller gets when it asks for that queued reload. `reset(); await loadNext()` waits
  // for the fresh page, not only for the stale request to be noticed.
  let queuedReload: Promise<void> | null = null
  let resolveQueuedReload: (() => void) | null = null
  let observer: IntersectionObserver | null = null

  const hasMore = computed(() => !initialized.value || loadedPages.value < totalPages.value)

  async function loadNext(): Promise<void> {
    if (!hasMore.value) {
      return
    }

    if (pending.value) {
      // A request is already in flight. If it belongs to an older generation (e.g. a reset
      // happened), remember to reload for the current one once it settles, and hand the caller a
      // promise that resolves only after that reload has run.
      if (requestGeneration !== inFlightGeneration) {
        return queueReload()
      }

      return
    }

    pending.value = true
    error.value = null
    const generation = requestGeneration
    inFlightGeneration = generation

    try {
      await appendPage(generation)
    } catch (error_) {
      if (generation === requestGeneration) {
        error.value = error_ instanceof Error ? error_ : new Error('Failed to load')
      }
    } finally {
      await settle()
    }
  }

  async function appendPage(generation: number): Promise<void> {
    const page = await options.fetchPage(loadedPages.value, size)

    if (generation !== requestGeneration) {
      return
    }

    const seen = new Set(items.value.map(getKey))

    for (const item of page.content) {
      const key = getKey(item)

      if (!seen.has(key)) {
        seen.add(key)
        items.value.push(item)
      }
    }

    totalPages.value = page.totalPages
    loadedPages.value = page.page + 1
    initialized.value = true
    hasLoaded.value = true
  }

  // Releases the in-flight slot and fires a queued reload once settled. This runs for every request
  // (even superseded ones) so the in-flight slot is always freed.
  async function settle(): Promise<void> {
    pending.value = false
    inFlightGeneration = -1

    if (reloadQueued) {
      reloadQueued = false
      await loadNext()

      const resolve = resolveQueuedReload
      queuedReload = null
      resolveQueuedReload = null
      resolve?.()
    }
  }

  function queueReload(): Promise<void> {
    if (queuedReload === null) {
      queuedReload = new Promise((resolve) => {
        resolveQueuedReload = resolve
      })
    }

    reloadQueued = true

    return queuedReload
  }

  function reset(): void {
    // Bump so any in-flight request is treated as superseded. Do not clear `pending`: it stays
    // owned by the in-flight request until it settles.
    requestGeneration++
    items.value = []
    totalPages.value = 0
    loadedPages.value = 0
    initialized.value = false
    error.value = null
  }

  function observeSentinel(): void {
    if (observer) {
      observer.disconnect()
      observer = null
    }

    if (sentinelRef.value && typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) {
            void loadNext()
          }
        },
        { rootMargin: '200px' }
      )
      observer.observe(sentinelRef.value)
    }
  }

  watch(sentinelRef, () => {
    observeSentinel()
  })

  onMounted(() => {
    void loadNext()
  })

  onBeforeUnmount(() => {
    if (observer) {
      observer.disconnect()
      observer = null
    }
  })

  return { items, pending, error, hasMore, hasLoaded, loadNext, reset, sentinelRef }
}

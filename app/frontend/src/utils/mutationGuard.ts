import type { EntryKey, QueryCache } from '@pinia/colada'

const maxGeneration = new Map<string, number>()
const activeGenerations = new Map<string, Set<number>>()

function keyOf(key: readonly unknown[]): string {
  return JSON.stringify(key)
}

export function nextGeneration(key: readonly unknown[]): number {
  const k = keyOf(key)
  const next = (maxGeneration.get(k) ?? 0) + 1
  maxGeneration.set(k, next)

  const active = activeGenerations.get(k) ?? new Set<number>()
  active.add(next)
  activeGenerations.set(k, active)

  return next
}

export function settleGeneration(key: readonly unknown[], generation: number): boolean {
  const k = keyOf(key)
  const active = activeGenerations.get(k)

  if (!active) {
    return true
  }

  active.delete(generation)

  if (active.size === 0) {
    activeGenerations.delete(k)
    return true
  }

  return false
}

export interface ReconcileOptions<Data> {
  /** What the cache held before the optimistic write; restored when this write is superseded. */
  previous?: Data | null
  /** The server's answer; written when this is the newest write in flight. */
  confirmed?: Data
}

/**
 * Settles one optimistic write against the cache. Only the newest write may write the cache with
 * its own answer: an older one that settles late either restores the previous value (a failure) or
 * does nothing (a success), and the final one in flight refetches from the store. Every mutation
 * that writes optimistically goes through this rule, so the three of them cannot drift.
 */
export function reconcileWrite<Data>(
  queryCache: QueryCache,
  key: EntryKey,
  generation: number | undefined,
  options: ReconcileOptions<Data> = {}
): void {
  if (generation === undefined) {
    return
  }

  const isFinal = settleGeneration(key, generation)

  if (isFinal) {
    void queryCache.invalidateQueries({ key, exact: true })
    return
  }

  // A write that has been superseded must not touch the cache: the newer write owns the optimistic
  // value, and restoring an older snapshot here would discard it.
  if (!isNewestGeneration(key, generation)) {
    return
  }

  if (options.confirmed !== undefined) {
    queryCache.setQueryData(key, options.confirmed)
  } else if (options.previous !== undefined && options.previous !== null) {
    queryCache.setQueryData(key, options.previous)
  }
}

function isNewestGeneration(key: readonly unknown[], generation: number): boolean {
  return (maxGeneration.get(keyOf(key)) ?? 0) === generation
}

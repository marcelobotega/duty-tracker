import { computed, onScopeDispose, ref } from 'vue'
import type { OnCallPeriodReport } from '~/contract/report'
import { api, call, reportFailure, reportSuccess } from '~/api'

/**
 * `Copy for MyHR`: the report the report segment is showing, serialized once and kept as the JSON
 * the MyHR extension pastes. The write goes through `clipboard:writeText`, never
 * `navigator.clipboard`, because the app denies every Chromium permission check.
 *
 * The armed value is deliberately not one plain `ref`. Two races decide this shape:
 *
 * - **A stale answer must not arm the action.** The segment arms from a computed that drops pending
 *   and errored answers, so a cached Pinia Colada value cannot leave `Copy for MyHR` enabled while
 *   the screen is refetching or showing a failure.
 * - **An unmount must not clear a newer screen's value, and a late copy must say nothing.** Each
 *   consumer owns the armed value through the token it received, `reset(ownerToken)` clears only
 *   when that token is still the owner, and a write that lands after ownership changed reports
 *   neither success nor failure.
 *
 * The armed value is period-scoped: `copy(periodId)` refuses a report armed for another period.
 */
export interface ArmedReport {
  readonly periodId: number
  readonly json: string
}

const armed = ref<ArmedReport | null>(null)
let owner: symbol | null = null

export function useMyhrCopy() {
  const token = Symbol('myhr-copy-owner')
  owner = token

  /** Whether any report is armed. The header asks `readyFor(periodId)` instead. */
  const ready = computed(() => armed.value !== null)

  /** Whether the report armed for this period is the one the header's action may copy. */
  function readyFor(periodId: number): boolean {
    return armed.value !== null && armed.value.periodId === periodId
  }

  /** Serializes at arm time, so the JSON the clipboard receives cannot drift with the screen. */
  function setReport(periodId: number, report: OnCallPeriodReport | undefined): void {
    if (owner !== token) {
      return
    }

    armed.value = report === undefined ? null : { periodId, json: JSON.stringify(report) }
  }

  /** Clears the armed value only for its owner, so an unmount cannot disarm a newer screen. */
  function reset(ownerToken: symbol): void {
    if (owner !== ownerToken) {
      return
    }

    armed.value = null
    owner = null
  }

  async function copy(periodId: number): Promise<void> {
    if (armed.value === null || armed.value.periodId !== periodId) {
      return
    }

    const armedAtStart = armed.value
    const ownerAtStart = owner

    try {
      await call(() => api().clipboard.writeText({ text: armedAtStart.json }))
    } catch (error) {
      // A late failure from a previous period stays silent too, not only a late success.
      if (owner !== ownerAtStart || armed.value !== armedAtStart) {
        return
      }
      reportFailure(error, 'Could not copy the report')

      return
    }

    // The owner went away, or another period armed, while the write was in flight.
    if (owner !== ownerAtStart || armed.value !== armedAtStart) {
      return
    }

    reportSuccess('Report copied for MyHR')
  }

  onScopeDispose(() => reset(token))

  return { ready, readyFor, setReport, copy, reset, token }
}

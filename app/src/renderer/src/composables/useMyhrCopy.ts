import { computed, ref } from 'vue'
import type { OnCallPeriodReport } from '../../../contract/report'
import { api, call, reportFailure } from '~/api'
import { toast } from '~/toast'

/**
 * `Copy for MyHR`: the report the segment is showing, written to the clipboard as the JSON the MyHR
 * extension pastes.
 *
 * The report is the segment's answer, so the segment owns its lifetime: it sets the value whenever
 * the query answers and clears it on unmount, so nothing outlives the screen that showed it. The
 * header only asks whether a report is ready to copy.
 *
 * The write goes through `clipboard:writeText`, never `navigator.clipboard`: the app denies every
 * Chromium permission check, so the browser API fails where the main process's clipboard works.
 */
const report = ref<OnCallPeriodReport | null>(null)

export function useMyhrCopy() {
  const ready = computed(() => report.value !== null)

  function setReport(next: OnCallPeriodReport | undefined): void {
    report.value = next ?? null
  }

  function reset(): void {
    report.value = null
  }

  async function copy(): Promise<void> {
    if (report.value === null) {
      return
    }

    try {
      await call(() => api().clipboard.writeText({ text: JSON.stringify(report.value) }))

      toast('Report copied for MyHR')
    } catch (error) {
      reportFailure(error, 'Could not copy the report')
    }
  }

  return { ready, setReport, copy, reset }
}

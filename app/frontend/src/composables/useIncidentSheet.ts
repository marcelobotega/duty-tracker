import { ref } from 'vue'

/**
 * The one request that opens the incident sheet from outside the incidents list.
 *
 * `Log incident` sits in the workspace header, which is the workspace's, while the list, the sheet
 * and the writes are the `Incidents` segment's. A counter rather than a boolean is what makes a
 * second press while the sheet is already open a second request, exactly like the tray's
 * `?incident=new` one-shot.
 *
 * Module state, as `usePeriodSheet` is: the window has one incident sheet, and a mounted
 * `IncidentSection` is the only thing that can answer the request.
 */
const request = ref(0)

export function useIncidentSheet() {
  function openCreate(): void {
    request.value += 1
  }

  return { request, openCreate }
}

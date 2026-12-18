import { nextTick, ref } from 'vue'

/**
 * The walk's one piece of state (#613): whether the sheet is open. The entry it shows is the
 * component's own ref, thrown away when the sheet closes — there is no stored position, so a
 * reopen starts at entry 1 and nothing can disagree with MyHR.
 *
 * The control that opened the sheet is remembered so closing returns focus to it. The dialog part
 * restores focus to a trigger it knows; this sheet is opened from the workspace header, outside the
 * part, so the page says where the reader came from.
 */
const open = ref(false)
let returnFocus: HTMLElement | null = null

export function useReportWalk() {
  function openWalk(): void {
    const active = document.activeElement

    returnFocus = active instanceof HTMLElement ? active : null
    open.value = true
  }

  function close(): void {
    open.value = false

    const target = returnFocus

    returnFocus = null

    void nextTick(() => {
      if (target?.isConnected === true) {
        target.focus()
      }
    })
  }

  return { open, openWalk, close }
}

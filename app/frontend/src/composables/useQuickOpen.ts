import { ref } from 'vue'

/**
 * Quick Open's one state (#614). `⌘K` sends the `quick-open` command and the shell opens the
 * palette; it is a command, not a destination, so it owns no route and no source-list row.
 *
 * Module state, like the period sheet's: the window has one palette, and the shell mounts it once
 * whether or not a screen asked for it.
 */
const open = ref(false)

export function useQuickOpen() {
  function openPalette(): void {
    open.value = true
  }

  function close(): void {
    open.value = false
  }

  return { open, openPalette, close }
}

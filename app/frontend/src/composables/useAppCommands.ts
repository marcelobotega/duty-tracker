import { onScopeDispose } from 'vue'
import type { Router } from 'vue-router'
import { appCommandSchema, type AppDestination } from '~/contract/commands'
import { TITLEBAR_HEIGHT } from '~/contract/window'
import { usePeriodSheet } from '~/composables/usePeriodSheet'
import { useQuickOpen } from '~/composables/useQuickOpen'
import { useSidebar } from '~/composables/useSidebar'

/**
 * The window's side of #506 and #614: the tray and the application menu send a command, and this
 * turns it into a route, a sheet or the shell's full-screen state. The renderer owns the paths, so
 * main names a screen ("log an incident for period 7") and this decides where that lives.
 *
 * The payload is parsed rather than trusted: `app:command` is declared in the contract like an
 * operation, and a malformed command is ignored instead of navigating somewhere unintended.
 */
/**
 * The contract names a screen, never a route (`contract/commands.ts`); this is the one place the
 * two vocabularies meet. They happen to spell the same names today, which is why the mapping is
 * written once rather than assumed.
 */
const DESTINATION_ROUTES: Record<AppDestination, string> = {
  current: 'current',
  periods: 'periods',
  settings: 'settings'
}

export function useAppCommands(router: Router): void {
  const { openCreate, savePending } = usePeriodSheet()
  const { openPalette } = useQuickOpen()
  const sidebar = useSidebar()

  const stop = window.api.commands.on((command) => {
    const parsed = appCommandSchema.safeParse(command)

    if (!parsed.success) {
      return
    }

    switch (parsed.data.type) {
      case 'navigate':
        void router.push({ name: DESTINATION_ROUTES[parsed.data.destination] })

        return
      case 'new-period':
        // An edit's save owns the shared sheet until it settles: replacing its period with a create
        // would remount the form and throw away the write it is still showing.
        if (!savePending.value) {
          openCreate()
        }

        return
      case 'quick-open':
        openPalette()

        return
      case 'window-state':
        setTitlebarHeight(parsed.data.fullscreen ? 0 : TITLEBAR_HEIGHT)
        sidebar.setFullscreen(parsed.data.fullscreen)

        return

      case 'toggle-sidebar':
        if (document.querySelector('[aria-modal="true"]') === null) {
          sidebar.toggleSidebar(false)
        }

        return
      case 'log-incident':
        void router.push({
          name: 'period',
          params: { id: parsed.data.periodId },
          // The detail screen opens its incident dialog and clears this, so a reload does not
          // reopen it.
          query: { incident: 'new' }
        })

        return
      case 'open-report':
        void router.push({
          name: 'period-report',
          params: { id: parsed.data.periodId }
        })
    }
  })

  onScopeDispose(stop)
}

/**
 * Full screen collapses the band and its leading pocket (`docs/design/screens.md` § Full screen):
 * AppKit hides the title bar and the lights, and no media query reports it. The token is the one
 * place the height lives, so a transition writes it rather than a second class.
 */
function setTitlebarHeight(height: number): void {
  document.documentElement.style.setProperty('--titlebar-height', `${height}px`)
}

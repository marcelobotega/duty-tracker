import { onScopeDispose } from 'vue'
import type { Router } from 'vue-router'
import { isAppDestination } from '~/contract/commands'
import { TITLEBAR_HEIGHT } from '~/contract/window'
import { usePeriodSheet } from '~/composables/usePeriodSheet'
import { useQuickOpen } from '~/composables/useQuickOpen'
import { useSidebar } from '~/composables/useSidebar'

/**
 * The window's side of #506 and #614: the tray and the application menu send a command, and this
 * turns it into a route, a sheet or the shell's full-screen state. The renderer owns the paths, so
 * main names a screen ("log an incident for period 7") and this decides where that lives.
 *
 * The payload is generated from Go's command struct (#737); the guard drops a missing field so a
 * malformed payload cannot navigate somewhere unintended.
 */
const DESTINATION_ROUTES = {
  current: 'current',
  periods: 'periods',
  settings: 'settings'
} as const

export function useAppCommands(router: Router): void {
  const { openCreate, savePending } = usePeriodSheet()
  const { openPalette } = useQuickOpen()
  const sidebar = useSidebar()

  const stop = window.api.commands.on((command) => {
    switch (command.type) {
      case 'navigate':
        navigateTo(router, command.destination)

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
        if (command.fullscreen !== null && command.fullscreen !== undefined) {
          setTitlebarHeight(command.fullscreen ? 0 : TITLEBAR_HEIGHT)
          sidebar.setFullscreen(command.fullscreen)
        }

        return
      case 'toggle-sidebar':
        if (document.querySelector('[aria-modal="true"]') === null) {
          sidebar.toggleSidebar(false)
        }

        return
      case 'log-incident':
        openIncidentFor(router, command.periodId)

        return
      case 'open-report':
        openReportFor(router, command.periodId)

        return
    }
  })

  onScopeDispose(stop)
}

function navigateTo(router: Router, destination: string | null | undefined): void {
  if (isAppDestination(destination)) {
    void router.push({ name: DESTINATION_ROUTES[destination] })
  }
}

function openIncidentFor(router: Router, periodId: number | null | undefined): void {
  if (typeof periodId !== 'number') {
    return
  }

  void router.push({
    name: 'period',
    params: { id: periodId },
    // The detail screen opens its incident dialog and clears this, so a reload does not
    // reopen it.
    query: { incident: 'new' }
  })
}

function openReportFor(router: Router, periodId: number | null | undefined): void {
  if (typeof periodId !== 'number') {
    return
  }

  void router.push({
    name: 'period-report',
    params: { id: periodId }
  })
}

/**
 * Full screen collapses the band and its leading pocket (`docs/design/screens.md` § Full screen):
 * AppKit hides the title bar and the lights, and no media query reports it. The token is the one
 * place the height lives, so a transition writes it rather than a second class.
 */
function setTitlebarHeight(height: number): void {
  document.documentElement.style.setProperty('--titlebar-height', `${height}px`)
}

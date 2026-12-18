import { PiniaColada } from '@pinia/colada'
import { flushPromises } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { createApp, type App as VueApp } from 'vue'
import type { Router } from 'vue-router'
import { vi } from 'vitest'
import App from '~/App.vue'
import { usePeriodSheet } from '~/composables/usePeriodSheet'
import { useSidebar } from '~/composables/useSidebar'
import type { OperationName } from '~/contract/operations'
import { createAppRouter } from '~/router'
import { HISTORY_PAGE, NOW, PERIOD, PROFILE, RATE_PAGE } from '../../renderer/support/data'
import {
  installMockBridge,
  SET_UP,
  success,
  type BridgeHandler
} from '../../renderer/support/mock-bridge'

/** A period list with no rows, so Current offers the create action instead of a workspace. */
export const EMPTY_PAGE = {
  content: [],
  page: 0,
  size: 20,
  totalElements: 0,
  totalPages: 0
}

/**
 * The real renderer's bridge stub in a browser test: the same operations the happy-dom suites
 * answer, through the real `createBridge`, so the app reaches `window.api` exactly as it does in
 * the window. A suite overrides only the answers its scenario needs.
 */
export function installDefaultBridge(
  overrides: Partial<Record<OperationName, BridgeHandler>> = {}
): void {
  installMockBridge({
    'setup:status': () => SET_UP,
    'clock:now': () => success(NOW),
    'onCallPeriods:list': () => success(HISTORY_PAGE),
    'onCallPeriods:get': () => success(PERIOD),
    'incidents:list': () => success(EMPTY_PAGE),
    'profile:get': () => success(PROFILE),
    'compensationRates:list': () => success(RATE_PAGE),
    'theme:get': () => success({ preference: 'system' }),
    'update:status': () =>
      success({ version: '1.3.0', staged: null, dismissed: false, enabled: true }),
    'sidebar:set': () => success(null),
    ...overrides
  })
}

export interface MountedRenderer {
  app: VueApp
  router: Router
  root: HTMLElement
  unmount: () => void
}

/**
 * Mounts the real App through the same Vue plugins as `src/main.ts`, with the real hash-history
 * router, in the browser page. The address is set before the router is created, so a path starts
 * from the hash the way a reload in the window does.
 */
export async function mountApp(path = '/'): Promise<MountedRenderer> {
  window.history.replaceState(null, '', `#${path}`)

  const root = document.createElement('div')
  root.id = 'app'
  root.className = 'isolate'
  document.body.append(root)

  const router = createAppRouter()
  const app = createApp(App)
  app.use(createPinia())
  app.use(PiniaColada)
  app.use(router)
  app.mount(root)
  await router.isReady()
  await flushPromises()

  let unmounted = false

  return {
    app,
    router,
    root,
    unmount() {
      if (unmounted) {
        return
      }

      unmounted = true
      app.unmount()
      root.remove()
      usePeriodSheet().close()
      useSidebar().reset()
      document.body.innerHTML = ''
      window.history.replaceState(null, '', '#/')
      window.localStorage.clear()
      vi.unstubAllGlobals()
    }
  }
}

/** A button by its visible label, in document order. */
export function buttonNamed(label: string): HTMLElement | undefined {
  return [...document.querySelectorAll<HTMLElement>('button')].find(
    (button) => button.textContent?.trim() === label
  )
}

/** A link with the given label inside the selector's subtree. */
export function linkNamed(scope: string, label: string): HTMLElement | undefined {
  return [...document.querySelectorAll<HTMLElement>(`${scope} a`)].find(
    (link) => link.textContent?.trim() === label
  )
}

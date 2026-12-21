import { createRouter, createWebHashHistory, type RouteRecordRaw } from 'vue-router'
import CurrentPage from '~/pages/CurrentPage.vue'
import NotFoundPage from '~/pages/NotFoundPage.vue'
import PeriodEarningsSegment from '~/pages/PeriodEarningsSegment.vue'
import PeriodIncidentsSegment from '~/pages/PeriodIncidentsSegment.vue'
import PeriodReportSegment from '~/pages/PeriodReportSegment.vue'
import PeriodWorkspacePage from '~/pages/PeriodWorkspacePage.vue'
import PeriodsPage from '~/pages/PeriodsPage.vue'
import SettingsAllowancePage from '~/pages/SettingsAllowancePage.vue'
import SettingsDataPage from '~/pages/SettingsDataPage.vue'
import SettingsFeedPage from '~/pages/SettingsFeedPage.vue'
import SettingsLayout from '~/pages/SettingsLayout.vue'
import SettingsProfilePage from '~/pages/SettingsProfilePage.vue'
import SettingsUpdatesPage from '~/pages/SettingsUpdatesPage.vue'

/**
 * The contract's route map (`docs/design/screens.md` § The route map), row by row.
 *
 * Hash history, not HTML5 history: the renderer is served from `app://`, where a deep path like
 * `/periods` has no file behind it. With a hash, every route is a request for `index.html`.
 *
 * The two form routes are gone rather than aliased: creating and editing a period are one sheet,
 * opened from `?edit` on the workspace (and from `New period`), and the incident sheet from
 * `?incident=new`. A deleted route falls through to `not-found`, because a stale link that still
 * worked would be a second way into a screen the contract does not have.
 */
export const appRoutes: RouteRecordRaw[] = [
  { path: '/', name: 'current', component: CurrentPage },
  { path: '/periods', name: 'periods', component: PeriodsPage },
  {
    path: '/settings',
    name: 'settings',
    component: SettingsLayout,
    // `/settings` is a destination, not a screen: the index redirects to the first pane.
    redirect: { name: 'settings-profile' },
    children: [
      { path: 'profile', name: 'settings-profile', component: SettingsProfilePage },
      { path: 'allowance', name: 'settings-allowance', component: SettingsAllowancePage },
      { path: 'feed', name: 'settings-feed', component: SettingsFeedPage },
      { path: 'data', name: 'settings-data', component: SettingsDataPage },
      { path: 'updates', name: 'settings-updates', component: SettingsUpdatesPage }
    ]
  },
  {
    // `(\d+)` stays: a non-numeric id is not a period, so it falls to `not-found` instead of asking
    // the store for something that cannot exist.
    path: String.raw`/oncall/:id(\d+)`,
    component: PeriodWorkspacePage,
    children: [
      // The workspace's own address is the `Incidents` segment: an empty path, so `/oncall/:id`
      // is one route with the segment selected rather than a fourth address.
      { path: '', name: 'period', component: PeriodIncidentsSegment },
      { path: 'earnings', name: 'period-earnings', component: PeriodEarningsSegment },
      { path: 'report', name: 'period-report', component: PeriodReportSegment }
    ]
  },
  // Inside the shell, so the source list survives a dead address.
  { path: '/:pathMatch(.*)*', name: 'not-found', component: NotFoundPage }
]

/**
 * The routes the window mounts. `createAppRouter` and the tests build from this one list, so a
 * route the tests visit is the route the window has.
 */
export const routes: RouteRecordRaw[] = appRoutes

export function createAppRouter(): ReturnType<typeof createRouter> {
  return createRouter({
    history: createWebHashHistory(),
    routes
  })
}

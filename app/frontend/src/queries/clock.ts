import { defineQueryOptions } from '@pinia/colada'
import { api, call } from '~/api'
import { QUERY_KEYS } from '~/queries/keys'

/**
 * How often a screen that labels periods re-reads the clock, in milliseconds.
 *
 * The answer is the wall clock to the minute, and a status changes on a minute boundary: at the
 * handover the ended period becomes past and the next one active. A screen can stay open across
 * that boundary — the home screen is the one that is open all day — so the cached minute is
 * refreshed once a minute. Colada has no `refetchInterval` in this version, so the timer lives in
 * `useNow`, which is the composable every screen shares and which clears it when the screen unmounts.
 */
export const CLOCK_REFRESH_INTERVAL_MS = 60_000

/**
 * The business wall clock, `'YYYY-MM-DDTHH:MM'`, answered by the main process (#500).
 *
 * Screens ask for it rather than calling `new Date()`: the renderer may not read the clock
 * (`eslint.config.mjs`), and a wall-clock value in the app is always the Europe/Amsterdam one the
 * store keeps. A cached minute is enough to label a period scheduled, active or past.
 */
export const nowQuery = defineQueryOptions({
  key: QUERY_KEYS.clock.root(),
  query: () => call(() => api().clock.now())
})

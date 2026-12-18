import type { AppCommandPayload } from '../../bindings/github.com/marcelorodrigo/duty-tracker/app/internal/contract/index.js'

/** The typed `app:command` payload Go emits through the Wails event runtime. */
export type AppCommand = AppCommandPayload

/**
 * The three source-list destinations a `navigate` command names (#614). The command names a
 * screen, not a renderer route: the router's paths are the renderer's business.
 */
export const APP_DESTINATIONS = ['current', 'periods', 'settings'] as const

export type AppDestination = (typeof APP_DESTINATIONS)[number]

export function isAppDestination(value: string | null | undefined): value is AppDestination {
  return value !== null && value !== undefined && (APP_DESTINATIONS as readonly string[]).includes(value)
}

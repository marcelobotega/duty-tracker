import { z } from 'zod'

/**
 * The commands the main process sends to the window when the user acts in the tray or the
 * application menu (#506). Operations are request/answer; this is a notification, so it has its own
 * small schema rather than a fake operation name.
 *
 * Like the rest of `contract/`, this file imports neither Electron nor Node — but it does import
 * zod, so the preload imports the channel from `names.ts` instead.
 */
export { APP_COMMAND_CHANNEL } from './names'

/**
 * The three source-list destinations a `navigate` command names (#614). The command names a screen,
 * not a renderer route: the router's paths are the renderer's business.
 */
export const APP_DESTINATIONS = ['current', 'periods', 'settings'] as const

export type AppDestination = (typeof APP_DESTINATIONS)[number]

/**
 * What a menu-bar click asks the window to do. The command names a screen, not a renderer route:
 * the router's paths are the renderer's business, and this list is the part main and renderer agree
 * on.
 *
 * Every accelerator is a menu accelerator over this one channel (`docs/design/shell.md` § The
 * application menu): `⌘1..3` and `⌘,` carry `navigate`, `⌘N` opens the period sheet, `⌘K` opens
 * Quick Open, and the full-screen state arrives as `window-state` so the shell can collapse its
 * title-bar band.
 */
export const appCommandSchema = z.discriminatedUnion('type', [
  /** Go to one of the three destinations and open nothing. */
  z.object({ type: z.literal('navigate'), destination: z.enum(APP_DESTINATIONS) }),
  /** The period sheet in create mode, the way `log-incident` opens the incident sheet. */
  z.object({ type: z.literal('new-period') }),
  /** A command palette over periods and Settings panes — a command, not a destination. */
  z.object({ type: z.literal('quick-open') }),
  /** AppKit hides the native title bar and the lights; the shell collapses its band to match. */
  z.object({ type: z.literal('window-state'), fullscreen: z.boolean() }),
  z.object({ type: z.literal('toggle-sidebar') }),
  /** Open a period's screen with its log-incident dialog waiting. */
  z.object({ type: z.literal('log-incident'), periodId: z.int().positive() }),
  /** Open a period's report. */
  z.object({ type: z.literal('open-report'), periodId: z.int().positive() }),
  /**
   * A signed update has been downloaded and staged; the window's top right shows its non-blocking
   * notice. It carries the version so the notice names what is about to be installed.
   */
  z.object({ type: z.literal('update-ready'), version: z.string().min(1) }),
  /**
   * The staged version's notice was dismissed in main (the renderer's Dismiss, or the restart
   * dialog's Later): the window hides its notice for that version. Nothing is retained.
   */
  z.object({ type: z.literal('update-dismissed'), version: z.string().min(1) })
])

export type AppCommand = z.infer<typeof appCommandSchema>

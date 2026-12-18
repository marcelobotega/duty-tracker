import type { IconName } from '~/icons'

/** One row of the source list: a stateless destination, its path and its icon concept. */
export interface Destination {
  readonly to: string
  readonly label: string
  readonly icon: IconName
}

/** One row of the Settings sidebar: a pane, the route it is reached by and its icon concept. */
export interface SettingsPane {
  readonly name: string
  readonly label: string
  readonly icon: IconName
  readonly updateReadyDot?: boolean
}

/**
 * The two destinations the window navigates between (`docs/design/screens.md` § The source list).
 *
 * Nothing here carries state: no count, no unread dot, no progress ring. A row is a name, a path and
 * a glyph, and the list is the contract's two rows rather than a place to hang a badge. Settings is
 * reached from the sidebar footer's icon menu (#677), not from a source-list row.
 */
export const DESTINATIONS: readonly Destination[] = [
  { to: '/', label: 'Current', icon: 'currentPeriod' },
  { to: '/periods', label: 'Periods', icon: 'periods' }
]

/**
 * The five panes Settings is made of (#676), in the order the sidebar lists them.
 *
 * One list, read by the sidebar navigation and by the layout that titles the pane, so a fifth pane
 * is one row here rather than an edit in every place that names them.
 */
export const SETTINGS_PANES: readonly SettingsPane[] = [
  { name: 'settings-profile', label: 'Profile', icon: 'profile' },
  { name: 'settings-allowance', label: 'Allowance', icon: 'earnings' },
  { name: 'settings-feed', label: 'Calendar feed', icon: 'periodActive' },
  { name: 'settings-data', label: 'Data', icon: 'database' },
  { name: 'settings-updates', label: 'Updates', icon: 'update', updateReadyDot: true }
]

/**
 * Whether a route is Settings' own, asked of the list so a pane the list gains cannot be missing
 * from the sidebar (#676). `/settings` is the parent the index redirect leaves from.
 */
export function isSettingsRoute(name: unknown): boolean {
  return name === 'settings' || SETTINGS_PANES.some((pane) => pane.name === name)
}

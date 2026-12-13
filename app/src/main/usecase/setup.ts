import type { SetupStatus } from '../../contract/setup'
import type { Clock } from '../domain/clock'
import { formatLocalDateTime } from '../domain/local-date-time'
import type { ThemeApplier, ThemeReader } from './theme'

/**
 * The first-run setup (#504), one module for the resource: status, completion and reset share
 * the one definition of what "set up" means. The reads are declared here rather than imported
 * from the store so the use-case layer cannot reach the database (the #473 dependency rules).
 * `store.setup` and `store.state` satisfy them structurally.
 */
export interface SetupReader {
  read(): { readonly completedAt: string | null }
}

export interface SeedState {
  /** False once the store holds more than the migrations' seed — see `state.holdsOnlySeed`. */
  holdsOnlySeed(): boolean
}

export interface SetupCompleter extends SetupReader {
  /** Records the minute the wizard was dealt with, replacing an earlier record. */
  complete(completedAt: string): void
}

export interface SeedRestore extends SeedState {
  /** Empties the five tables and the recorded settings and writes the migrations' seed back. */
  resetToSeed(): void
}

/**
 * `GET /setup` in spirit (#504): whether the window should show the first-run wizard instead of the
 * shell. Read, not remembered — the answer is the store's, so a reset (which empties it) is due again
 * without a second flag to keep in step.
 */
export function setupStatus(setup: SetupReader, state: SeedState) {
  return (): SetupStatus => currentStatus(setup, state)
}

/**
 * The status the store answers right now. The three use cases end with it, so what "set up" means is
 * written once: a recorded minute, or a store the seed alone does not explain.
 */
export function currentStatus(setup: SetupReader, state: SeedState): SetupStatus {
  return toStatus(setup.read().completedAt, state.holdsOnlySeed())
}

/**
 * The record and the store's contents in one answer. Both mean "setup is behind us": the recorded
 * minute says the wizard ran, and content the seed alone does not explain says the app was used — a
 * store upgraded from a build without a wizard has the second and not the first.
 */
export function toStatus(completedAt: string | null, holdsOnlySeed: boolean): SetupStatus {
  return { completedAt, completed: completedAt !== null || !holdsOnlySeed }
}

/**
 * The wizard's last step (#504): record that it ran, stamped with the business clock the way every
 * other row this app writes is. A skip records it too — the default seed is a decision, not unfinished
 * work — which is why this takes no input.
 */
export function completeSetup(setup: SetupCompleter, clock: Clock, state: SeedState) {
  return (): SetupStatus => {
    setup.complete(formatLocalDateTime(clock.now()))

    return currentStatus(setup, state)
  }
}

/**
 * Back to the first run (#504): what `state.resetToSeed` calls a first-run state — the seed's profile
 * and rate table, no periods, holidays or incidents, and no recorded settings — so the wizard is due
 * again and both of its paths work on a store that has been used before.
 *
 * There is no undo, so the only caller is the reset the data screen asks for behind a confirmation.
 * It is also the path a suite walks to prove the wizard without deleting the database file.
 */
export function resetSetup(setup: SetupReader, state: SeedRestore) {
  return (): SetupStatus => {
    state.resetToSeed()

    return currentStatus(setup, state)
  }
}

/**
 * The setup operations as the handler map reads them. The reset re-applies the stored theme
 * preference (the seed restores the recorded settings), so the factory takes the applier too.
 */
export function createSetupHandlers(
  setup: SetupCompleter,
  state: SeedRestore,
  clock: Clock,
  settings: ThemeReader,
  applyTheme: ThemeApplier
) {
  return {
    'setup:status': setupStatus(setup, state),
    'setup:complete': completeSetup(setup, clock, state),
    'setup:reset': () => {
      const status = resetSetup(setup, state)()

      applyTheme(settings.readTheme())

      return status
    }
  }
}

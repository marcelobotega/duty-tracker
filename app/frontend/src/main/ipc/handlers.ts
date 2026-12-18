import type { OperationHandlers } from '.'
import { parseCalendarFeed } from '../domain/calendar-feed'
import type { Clock } from '../domain/clock'
import { formatLocalDateTime } from '../domain/local-date-time'
import type { CalendarFeedGateway } from '../gateway/calendar-feed'
import type { Store } from '../store'
import { createCalendarFeedHandlers } from '../usecase/calendar-feed'
import { createCompensationRateHandlers } from '../usecase/compensation-rate'
import { createIncidentHandlers } from '../usecase/incident'
import { calculateIncidentOvertime } from '../usecase/incident/calculate'
import { createOnCallPeriodHandlers } from '../usecase/on-call-period'
import { calculateDayEntries } from '../usecase/on-call-period/day-entries'
import { calculateEarnings } from '../usecase/on-call-period/earnings'
import { generatePeriodReport } from '../usecase/on-call-period/report'
import { createProfileHandlers } from '../usecase/profile'
import { createSetupHandlers } from '../usecase/setup'
import { noUpdateService, type UpdateService } from '../updater/service'
import type { UpdateOutcome } from '../updater/check'
import { externalUrlFor } from '../platform/navigation-policy'
import { AppError } from '~/contract/result'
import type { UpdateCheckResult } from '~/contract/update'
import { createThemeHandlers, type ThemeApplier } from '../usecase/theme'
import { createUpdateSettingsHandlers } from '../usecase/update-settings'

/**
 * The operations this build answers, each wired to the use case that implements it. `OperationHandlers`
 * makes the compiler reject a missing operation, and the registry only ever listens on the contract's
 * channel names.
 *
 * The clock is a parameter rather than a `systemClock()` default, so the only un-frozen clock in the
 * app is the one `platform/app.ts` hands over and every test can say what "now" is. The calendar
 * feed gateway is a parameter for the same reason: no suite should reach the network to prove a
 * channel, and the composition root is where the real one is chosen.
 */
export function createHandlers(
  store: Store,
  clock: Clock,
  calendarFeed: CalendarFeedGateway,
  applyTheme: ThemeApplier,
  updates: UpdateService = noUpdateService(),
  onSidebarState: (open: boolean | null) => void = () => {},
  openExternalUrl: (url: string) => void = () => {}
): OperationHandlers {
  return {
    ...createProfileHandlers(store.profile, clock),
    // The window's one clock read: the answer is the injected clock's minute in Amsterdam, the same
    // text a stored timestamp carries (#500).
    'clock:now': () => ({ now: formatLocalDateTime(clock.now()) }),
    // The first-run wizard (#504): the store answers whether it is due, records the minute it was
    // dealt with, and goes back to the seed when the data screen asks it to. No input, because the one
    // thing a caller could say — "skip" — is the same write as finishing.
    ...createSetupHandlers(store.setup, store.state, clock, store.settings, applyTheme),
    ...createThemeHandlers(store.settings, applyTheme),
    // The update writes a range and prunes the holidays it no longer covers, so the period
    // handlers get the store's transaction: the two land together or not at all. The replace's
    // delete and insert are one transaction inside the repository.
    ...createOnCallPeriodHandlers(store.periods, store.holidays, clock, store.database),
    // The two calculations read the period, its holidays, the one profile, its incidents and the
    // rate table, and write nothing: the golden fixtures replay them through these two channels.
    'onCallPeriods:calculate': calculateDayEntries(store.periods, store.holidays, store.profile),
    'onCallPeriods:getEarnings': calculateEarnings(
      store.periods,
      store.holidays,
      store.profile,
      store.incidents,
      store.rates
    ),
    // The report composes both calculations: the day entries, then the overtime of every incident
    // grouped into MyHR lines. Every read happens once per period.
    'onCallPeriods:getReport': generatePeriodReport(
      store.periods,
      store.holidays,
      store.profile,
      store.incidents,
      store.rates
    ),
    // The incident operations read the period only to prove it exists and to bound the window, so
    // they get the two repositories they need and the clock that stamps a new row.
    ...createIncidentHandlers(store.incidents, store.periods, clock),
    // The incident's overtime context: the profile, the period's holidays and the allowance table are
    // read once here for the one incident, and the batch seam (`loadOvertimeContext`) reads them once
    // per period.
    'incidents:calculate': calculateIncidentOvertime(
      store.incidents,
      store.profile,
      store.holidays,
      store.rates
    ),
    ...createCompensationRateHandlers(store.rates),
    // The feed is fetched in the main process and parsed by the parser; the profile's URL is the only
    // input, as the endpoint had no body.
    ...createCalendarFeedHandlers(store.profile, clock, calendarFeed, parseCalendarFeed),
    // The window's half of the updater (#507, #612): main staged and verified the bundle, and the
    // banner asks for the swap. The service writes the detached script and quits, so this returns
    // before the process ends.
    'update:restart': async () => {
      await updates.restart()
    },
    // Settings → Data prints the one line the state vocabulary gives it. The check is asked for
    // here as a quiet one: the pane answers on screen, so a dialog over it would say it twice.
    'update:status': () => updates.status(),
    'update:check': async () => updateCheckResult(await updates.check({ interactive: false })),
    // Dismissal is recorded in main, so a window created later this launch does not replay the
    // notice; the staged bundle and the install on quit are untouched by it.
    'update:dismiss': () => {
      updates.dismiss()

      return updates.status()
    },
    // The pane's switch is a use case over the settings write and the service, like the theme's.
    ...createUpdateSettingsHandlers(store.settings, updates),
    'sidebar:set': ({ open }) => {
      onSidebarState(open)
    },
    'external:open': ({ url }) => {
      const external = externalUrlFor(url)

      if (external === null) {
        throw new AppError('VALIDATION_FAILED', 'The request did not pass validation.', {
          details: [
            { field: 'url', message: 'Only https, http and mailto URLs can be opened.' }
          ]
        })
      }

      openExternalUrl(external)
    }
  }
}

/**
 * The updater's outcome as the pane reads it. `refused`, `offline`, `invalid` and `failed` are one
 * sentence there — `Could not check for updates.` — with the reason underneath.
 */
function updateCheckResult(outcome: UpdateOutcome): UpdateCheckResult {
  switch (outcome.kind) {
    case 'ready':
      return { kind: 'ready', version: outcome.version }
    case 'up-to-date':
      return { kind: 'up-to-date', version: outcome.version }
    case 'refused':
      return {
        kind: 'failed',
        message: `The latest published release is ${outcome.version}, which is older than this build.`
      }
    default:
      return { kind: 'failed', message: outcome.message }
  }
}

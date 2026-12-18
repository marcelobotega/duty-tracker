import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { Result } from '../../../src/contract/result'
import type { Clock } from '../../../src/main/domain/clock'
import { registerOperations } from '../../../src/main/ipc'
import { createHandlers } from '../../../src/main/ipc/handlers'
import type { Store } from '../../../src/main/store'
import { FakeRegistrar } from '../ipc/fake-registrar'
import { unavailableCalendarFeed } from '../support/calendar-feed'
import { TempStore } from '../store/temp-store'
import { ignoreTheme } from '../support/theme'

/**
 * The golden fixtures as `fixtures/golden/README.md` describes them: the state to seed, one request,
 * and the response the fixture records.
 *
 * `app/AGENTS.md` documents why this reads a directory outside `app/`: the fixtures outlive the source
 * tree and define expected behaviour, and `app-ci.yml` runs on changes under
 * `fixtures/**` for the same reason.
 */

const GOLDEN_DIR = fileURLToPath(new URL('../../../../../fixtures/golden/', import.meta.url))

export interface GivenProfile {
  readonly workingDays: readonly string[]
  readonly workStartTime: string
  readonly workEndTime: string
  readonly hourlyRate: number
  readonly standbyWeekdaySaturdayPercentage: number
  readonly standbyWeekdaySundayHolidayPercentage: number
  readonly calendarFeedUrl?: string | null
}

export interface GivenPeriod {
  readonly startDateTime: string
  readonly endDateTime: string
  readonly holidays?: readonly { readonly date: string; readonly name: string }[]
  readonly incidents?: readonly {
    readonly name: string
    readonly startDateTime: string
    readonly endDateTime: string
  }[]
}

export interface GoldenFixture {
  readonly name: string
  readonly description: string
  readonly given: {
    /** `null` for a fixture that starts with no profile, as a first run does. */
    readonly profile?: GivenProfile | null
    readonly onCallPeriods?: readonly GivenPeriod[]
  }
  readonly request: {
    readonly method: string
    readonly path: string
    readonly body?: unknown
  }
  readonly expected: { readonly status: number; readonly body: unknown }
}

/** The fixture names in the directory that start with `prefix`, so a suite can prove it replays all. */
export function fixtureNames(prefix: string): string[] {
  return readdirSync(GOLDEN_DIR)
    .filter((file) => file.startsWith(prefix) && file.endsWith('.json'))
    .map((file) => file.replace(/\.json$/, ''))
    .sort()
}

export function readFixture(name: string): GoldenFixture {
  const document = JSON.parse(readFileSync(`${GOLDEN_DIR}${name}.json`, 'utf8')) as Omit<
    GoldenFixture,
    'name'
  >

  return { name, ...document }
}

/**
 * Seeds a fresh store with the profile first (created through the operation), then each period through the
 * create operation so its id is 1, 2, 3… — and replays the fixture's one request through the real
 * registry: store, use cases, both schemas and the `Result` envelope.
 *
 * Holidays go through `onCallPeriods:replaceHolidays` and incidents through `incidents:log`, matching
 * the fixture's `PUT …/holidays` and `POST /api/v1/incidents` requests. Seeding them through the
 * operations rather than the repository means every fixture's `given` is validated by the same
 * rules used for normal requests — a refused period or incident cannot be seeded into a golden case.
 *
 * The compensation-rate table is the fifth table the migrations seed and no fixture seeds: a rate
 * fixture starts from the 75 rows the migrations seed, and the mutations it asks
 * for land on this store only.
 */
export async function replayFixture(fixture: GoldenFixture, clock: Clock): Promise<Result<unknown>> {
  const temp = new TempStore()
  const store = temp.open()

  try {
    const registrar = new FakeRegistrar()
    registerOperations(registrar, createHandlers(store, clock, unavailableCalendarFeed, ignoreTheme))

    await seedProfile(fixture, registrar, store)

    let periodId = 0

    for (const period of fixture.given.onCallPeriods ?? []) {
      periodId += 1

      const created = await registrar.invoke('onCallPeriods:create', {
        startDateTime: period.startDateTime,
        endDateTime: period.endDateTime
      })

      if (!created.ok) {
        throw new Error(`${fixture.name} could not seed period ${periodId}: ${created.error.message}`)
      }

      if ((period.holidays ?? []).length > 0) {
        const replaced = await registrar.invoke('onCallPeriods:replaceHolidays', {
          id: periodId,
          holidays: period.holidays
        })

        if (!replaced.ok) {
          throw new Error(
            `${fixture.name} could not seed period ${periodId}'s holidays: ${replaced.error.message}`
          )
        }
      }

      for (const incident of period.incidents ?? []) {
        const logged = await registrar.invoke('incidents:log', {
          onCallPeriodId: periodId,
          ...incident
        })

        if (!logged.ok) {
          throw new Error(
            `${fixture.name} could not seed period ${periodId}'s incident ${incident.name}: ${logged.error.message}`
          )
        }
      }
    }

    return await registrar.invoke(...request(fixture))
  } finally {
    temp.dispose()
  }
}

/**
 * The capture truncates the profile table and creates the fixture's profile through `POST`, so this
 * deletes the seeded row and does the same through `profile:create`. The row keeps the id the seed
 * had (SQLite renumbers an empty table from one), which is what the fixture's profile body says.
 */
async function seedProfile(
  fixture: GoldenFixture,
  registrar: FakeRegistrar,
  store: Store
): Promise<void> {
  const existing = store.profile.find()

  if (existing !== undefined) {
    store.profile.deleteById(existing.id)
  }

  if (fixture.given.profile === undefined || fixture.given.profile === null) {
    return
  }

  const created = await registrar.invoke('profile:create', profilePayload(fixture.given.profile))

  if (!created.ok) {
    throw new Error(`${fixture.name} could not seed its profile: ${created.error.message}`)
  }
}

interface ProfileRequest {
  readonly workingDays?: readonly string[] | null
  readonly workStartTime?: string | null
  readonly workEndTime?: string | null
  readonly hourlyRate?: number | null
  readonly standbyWeekdaySaturdayPercentage?: number | null
  readonly standbyWeekdaySundayHolidayPercentage?: number | null
  readonly calendarFeedUrl?: string | null
}

/**
 * The fixture's profile in the strings the boundary accepts. Two conversions, because the fixture is
 * HTTP-level JSON while the store's contract is text: times lose their optional
 * seconds (`'09:00'` → `'09:00:00'`), and a number becomes the exact decimal it is — never rounded
 * here, so the operation's validation and the column's scale decide, as they do in production. A
 * rate of `1.004` passes validation and is stored as `1.00`; rounding it to `1.00` first would make
 * the replay refuse an input the operation accepts.
 */
function profilePayload(profile: ProfileRequest) {
  return {
    workingDays: profile.workingDays ?? null,
    workStartTime: withSeconds(profile.workStartTime),
    workEndTime: withSeconds(profile.workEndTime),
    hourlyRate: exactDecimal(profile.hourlyRate),
    standbyWeekdaySaturdayPercentage: exactDecimal(profile.standbyWeekdaySaturdayPercentage),
    standbyWeekdaySundayHolidayPercentage: exactDecimal(
      profile.standbyWeekdaySundayHolidayPercentage
    ),
    calendarFeedUrl: profile.calendarFeedUrl ?? null
  }
}

/**
 * The fixture's request as the operation and payload the window would send. Only the routes the
 * replayed fixtures use are wired, so a fixture naming another one fails loudly instead of passing.
 */
function request(fixture: GoldenFixture): [string, unknown] {
  const url = new URL(`http://localhost${fixture.request.path}`)
  const profile = url.pathname === '/api/v1/profile'
  const periods = url.pathname === '/api/v1/oncall-periods'
  const onePeriod = /^\/api\/v1\/oncall-periods\/(\d+)$/.exec(url.pathname)
  const periodHolidays = /^\/api\/v1\/oncall-periods\/(\d+)\/holidays$/.exec(url.pathname)
  const periodCalculation = /^\/api\/v1\/oncall-periods\/(\d+)\/(calculate|earnings|report)$/.exec(
    url.pathname
  )
  const rates = url.pathname === '/api/v1/compensation-rates'
  const oneRate = /^\/api\/v1\/compensation-rates\/(\d+)$/.exec(url.pathname)
  const incidents = url.pathname === '/api/v1/incidents'
  const oneIncident = /^\/api\/v1\/incidents\/(\d+)$/.exec(url.pathname)
  const incidentCalculation = /^\/api\/v1\/incidents\/(\d+)\/calculate$/.exec(url.pathname)
  const query = (name: string): number | undefined => {
    const value = url.searchParams.get(name)

    return value === null ? undefined : Number(value)
  }
  /** The list query every paginated table takes: `page`, `size` and the free-text `sort`. */
  const pageQuery = () => ({
    page: query('page'),
    size: query('size'),
    sort: url.searchParams.get('sort') ?? undefined
  })

  if (profile) {
    const body = fixture.request.body as ProfileRequest | undefined

    switch (fixture.request.method) {
      case 'GET':
        return ['profile:get', undefined]
      case 'POST':
        return ['profile:create', profilePayload(body ?? {})]
      case 'PUT':
        return ['profile:update', profilePayload(body ?? {})]
      case 'DELETE':
        return ['profile:delete', undefined]
    }
  }

  if (fixture.request.method === 'GET' && periods) {
    return ['onCallPeriods:list', pageQuery()]
  }

  if (fixture.request.method === 'GET' && onePeriod !== null) {
    return ['onCallPeriods:get', { id: Number(onePeriod[1]) }]
  }

  if (fixture.request.method === 'GET' && periodHolidays !== null) {
    return ['onCallPeriods:getHolidays', { id: Number(periodHolidays[1]) }]
  }

  if (fixture.request.method === 'PUT' && periodHolidays !== null) {
    return [
      'onCallPeriods:replaceHolidays',
      { id: Number(periodHolidays[1]), holidays: fixture.request.body }
    ]
  }

  if (periodCalculation !== null) {
    const id = Number(periodCalculation[1])

    if (fixture.request.method === 'POST' && periodCalculation[2] === 'calculate') {
      return ['onCallPeriods:calculate', { id }]
    }

    if (fixture.request.method === 'GET' && periodCalculation[2] === 'earnings') {
      return ['onCallPeriods:getEarnings', { id }]
    }

    if (fixture.request.method === 'GET' && periodCalculation[2] === 'report') {
      return ['onCallPeriods:getReport', { id }]
    }
  }

  if (fixture.request.method === 'POST' && periods) {
    return ['onCallPeriods:create', fixture.request.body]
  }

  if (fixture.request.method === 'POST' && incidentCalculation !== null) {
    return ['incidents:calculate', { id: Number(incidentCalculation[1]) }]
  }

  if (fixture.request.method === 'GET' && rates) {
    return ['compensationRates:list', pageQuery()]
  }

  if (fixture.request.method === 'POST' && rates) {
    return ['compensationRates:create', ratePayload(fixture.request.body)]
  }

  if (fixture.request.method === 'PUT' && oneRate !== null) {
    return [
      'compensationRates:update',
      { id: Number(oneRate[1]), ...rateEditPayload(fixture.request.body) }
    ]
  }

  if (fixture.request.method === 'DELETE' && oneRate !== null) {
    return ['compensationRates:delete', { id: Number(oneRate[1]) }]
  }

  if (fixture.request.method === 'POST' && incidents) {
    // The fixture body already has the contract shape: incident timestamps are whole minutes and
    // `wallClockTimestamp` accepts that same text, so nothing is rewritten here.
    return ['incidents:log', fixture.request.body]
  }

  if (fixture.request.method === 'GET' && incidents) {
    return [
      'incidents:list',
      { ...pageQuery(), onCallPeriodId: query('onCallPeriodId') ?? null }
    ]
  }

  if (fixture.request.method === 'GET' && oneIncident !== null) {
    return ['incidents:get', { id: Number(oneIncident[1]) }]
  }

  if (fixture.request.method === 'PUT' && oneIncident !== null) {
    return ['incidents:update', { id: Number(oneIncident[1]), ...(fixture.request.body as object) }]
  }

  if (fixture.request.method === 'DELETE' && oneIncident !== null) {
    return ['incidents:delete', { id: Number(oneIncident[1]) }]
  }

  throw new Error(
    `${fixture.name} asks for ${fixture.request.method} ${url.pathname}, which this replay does not route`
  )
}

interface RateRequest {
  readonly overtimeDayType: string
  readonly label: string
  readonly timeFrom: string
  readonly timeTo: string
  readonly percentage: number
}

interface RateEditRequest {
  readonly label: string
  readonly percentage: number
}

/**
 * The fixture's create body in the strings the boundary takes: slot boundaries as
 * `HH:mm` (a fixture may write `22:30:00` and also accepts `22:30`), and its percentage as the exact
 * decimal the number is.
 */
function ratePayload(body: unknown) {
  const rate = body as RateRequest

  return {
    overtimeDayType: rate.overtimeDayType,
    label: rate.label,
    timeFrom: minutes(rate.timeFrom),
    timeTo: minutes(rate.timeTo),
    percentage: exactDecimal(rate.percentage)
  }
}

/** The update body: the two values the app request could carry. */
function rateEditPayload(body: unknown) {
  const edit = body as RateEditRequest

  return { label: edit.label, percentage: exactDecimal(edit.percentage) }
}

function minutes(time: string): string {
  return time.slice(0, 5)
}

/**
 * A fixture's number as the decimal text the boundary accepts, unrounded. `String(number)` is the
 * shortest text that parses back to the same double, and the `.0` keeps a whole number a
 * `decimalString`, which requires a decimal point. An absent value stays absent, so a create defaults
 * and an update keeps the stored value.
 */
function exactDecimal(value: number | null | undefined): string | undefined {
  if (value === null || value === undefined) {
    return undefined
  }

  const text = String(value)

  return text.includes('.') ? text : `${text}.0`
}

function withSeconds(time: string | null | undefined): string | undefined {
  if (time === null || time === undefined) {
    return undefined
  }

  return time.length === 5 ? `${time}:00` : time
}

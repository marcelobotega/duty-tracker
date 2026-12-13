import type { Holiday, OnCallPeriod, OnCallPeriodList } from '../../contract/on-call-period'
import type { Clock } from '../domain/clock'
import { formatApiTimestamp } from '../domain/api-timestamp'
import {
  OnCallPeriodNotFoundError,
  OnCallPeriodOverlapError
} from '../domain/errors'
import { validateHolidays, type HolidayInput } from '../domain/holiday'
import { formatLocalDate } from '../domain/local-date'
import { compareLocalDateTimes, formatLocalDateTime, parseLocalDateTime } from '../domain/local-date-time'
import { validateOnCallPeriod } from '../domain/on-call-period'
import {
  readPage,
  toPageRequest,
  withIdTieBreaker,
  type PageQuery,
  type Pager,
  type SortOrder
} from './pagination'

/**
 * The on-call period operations (#491, #492) and the tray's current-period read (#506), one
 * module for the resource: CRUD, holidays and the row mapping sit together. The calculations
 * (`calculate`, earnings, report) stay in `on-call-period/` — they are the period-calculation
 * cluster, a separate concern.
 *
 * The rows in the strings the store keeps are declared here rather than imported from the store,
 * so the use-case layer cannot reach the database (the #473 dependency rules); `store.periods`
 * and `store.holidays` satisfy the interfaces structurally. The payloads are the shapes the
 * boundary already parsed: every value is the store's text (`'YYYY-MM-DDTHH:MM'`), never a Date.
 */
export interface PeriodRow {
  readonly id: number
  /** `'YYYY-MM-DDTHH:MM'`, the store's minute form. */
  readonly startDateTime: string
  readonly endDateTime: string
  readonly createdAt: string
}

export interface HolidayRow {
  /** `'YYYY-MM-DD'`. */
  readonly date: string
  readonly name: string
}

/** A holiday read for several periods at once, which is how a page is assembled in one query. */
export interface PeriodHolidayRow extends HolidayRow {
  readonly onCallPeriodId: number
}

/** `HolidayResponseMapper`: the row is already the API's shape, so this only drops the foreign key. */
export function toHolidayResponse(holiday: HolidayRow): Holiday {
  return { date: holiday.date, name: holiday.name }
}

/**
 * `OnCallPeriodResponse`, field for field. The timestamps go through `formatApiTimestamp`, because
 * the API wrote seconds that the store does not keep — and a golden fixture compares the text.
 */
export function toPeriodResponse(period: PeriodRow, holidays: readonly HolidayRow[]): OnCallPeriod {
  return {
    id: period.id,
    startDateTime: formatApiTimestamp(period.startDateTime),
    endDateTime: formatApiTimestamp(period.endDateTime),
    holidays: holidays.map(toHolidayResponse),
    createdAt: formatApiTimestamp(period.createdAt)
  }
}

export interface PeriodId {
  readonly id: number
}

export interface NewOnCallPeriod {
  readonly startDateTime: string
  readonly endDateTime: string
}

export interface OnCallPeriodUpdate {
  readonly id: number
  readonly startDateTime: string
  readonly endDateTime: string
}

/** The whole set a screen submits for one period: the replace is wholesale, not a row at a time. */
export interface HolidaySet {
  readonly id: number
  readonly holidays: readonly HolidayInput[]
}

export interface PeriodFinder {
  findById(id: number): PeriodRow | undefined
}

export interface PeriodHolidayReader {
  findByPeriodId(periodId: number): readonly HolidayRow[]
}

export interface PeriodCreator {
  create(values: {
    readonly startDateTime: string
    readonly endDateTime: string
    readonly createdAt: string
  }): PeriodRow

  existsOverlapping(start: string, end: string, excludeId: number | null): boolean
}

export interface PeriodUpdater {
  findById(id: number): PeriodRow | undefined

  update(
    id: number,
    values: { readonly startDateTime: string; readonly endDateTime: string }
  ): boolean

  existsOverlapping(start: string, end: string, excludeId: number | null): boolean
}

export interface PeriodDeleter {
  /** Returns whether a row was removed; the cascade takes its holidays and incidents with it. */
  deleteById(id: number): boolean
}

export interface PeriodLister {
  findAll(): PeriodRow[]
}

export interface PageHolidayReader {
  findByPeriodIds(periodIds: readonly number[]): PeriodHolidayRow[]
}

export interface UpdateHolidayStore {
  findByPeriodId(periodId: number): readonly HolidayRow[]

  /** A date the new range no longer covers stops being a holiday. */
  deleteOutOfRange(periodId: number, startDate: string, endDate: string): void
}

export interface HolidayReplacer {
  /**
   * Deletes the period's holidays and writes the new set in one transaction:
   * `store.holidays.replaceForPeriod` is where the two halves land together or not at all.
   */
  replaceForPeriod(periodId: number, holidays: readonly HolidayInput[]): void
}

/** What the store's `transaction` (§`main/store/database.ts`) offers a use case that needs one. */
export interface TransactionRunner {
  transaction<Result>(work: () => Result): Result
}

/** Everything the period operations need from `store.periods`; it satisfies this structurally. */
export interface PeriodRepository
  extends PeriodCreator, PeriodUpdater, PeriodFinder, PeriodDeleter, PeriodLister, Pager<PeriodRow> {}

/** Everything they need from `store.holidays`; it satisfies this structurally. */
export interface PeriodHolidayRepository
  extends PeriodHolidayReader, PageHolidayReader, UpdateHolidayStore, HolidayReplacer {}

/** `getOnCallPeriod` (#491): the period with its holidays, or `ON_CALL_PERIOD_MISSING`. */
export function getOnCallPeriod(periods: PeriodFinder, holidays: PeriodHolidayReader) {
  return (input: PeriodId): OnCallPeriod => {
    const period = periods.findById(input.id)

    if (period === undefined) {
      throw new OnCallPeriodNotFoundError(input.id)
    }

    return toPeriodResponse(period, holidays.findByPeriodId(period.id))
  }
}

/**
 * `createOnCallPeriod` (#491): validate the range, refuse an overlap, then stamp and store it.
 *
 * The response carries an empty holiday list — a period that has just been
 * created has no holidays, and the screen learns that without a second call.
 */
export function createOnCallPeriod(periods: PeriodCreator, clock: Clock) {
  return (input: NewOnCallPeriod): OnCallPeriod => {
    const start = parseLocalDateTime(input.startDateTime)
    const end = parseLocalDateTime(input.endDateTime)

    validateOnCallPeriod(start, end)

    if (periods.existsOverlapping(input.startDateTime, input.endDateTime, null)) {
      throw new OnCallPeriodOverlapError()
    }

    const created = periods.create({
      startDateTime: formatLocalDateTime(start),
      endDateTime: formatLocalDateTime(end),
      // The business clock, never the machine's: the row is stamped with the time the app means
      // (`domain/clock.ts`), supplied at the composition root.
      createdAt: formatLocalDateTime(clock.now())
    })

    return toPeriodResponse(created, [])
  }
}

/**
 * `deleteOnCallPeriod` (#491) answers with nothing.
 *
 * The operation deletes nothing and reports nothing when the id is gone: repeating a delete is not
 * an error, and the operation is the one place where "already deleted" and "deleted" are the same outcome.
 */
export function deleteOnCallPeriod(periods: PeriodDeleter) {
  return (input: PeriodId): void => {
    periods.deleteById(input.id)
  }
}

/**
 * The sortable-field whitelist. A field
 * that is not here is refused by `pagination.ts`, never silently dropped.
 */
export const SORTABLE_FIELDS = ['id', 'startDateTime', 'endDateTime', 'createdAt'] as const

/** The default order is newest period first. */
export const DEFAULT_SORT: readonly SortOrder[] = [{ field: 'startDateTime', direction: 'DESC' }]

/**
 * `listOnCallPeriods` (#491) applies `withIdTieBreaker` to its request.
 *
 * The holidays of the whole page arrive in one query and are grouped here, rather than one query per
 * period: a page of twenty periods should
 * not cost twenty round trips.
 */
export function listOnCallPeriods(periods: Pager<PeriodRow>, holidays: PageHolidayReader) {
  return (input: PageQuery): OnCallPeriodList => {
    const request = withIdTieBreaker(
      toPageRequest(input, { sortableFields: SORTABLE_FIELDS, defaultSort: DEFAULT_SORT })
    )
    const { rows: page, ...rest } = readPage(periods, request)

    const holidaysByPeriod = groupByPeriod(
      page.length === 0 ? [] : holidays.findByPeriodIds(page.map((period) => period.id))
    )

    return {
      content: page.map((period) => toPeriodResponse(period, holidaysByPeriod.get(period.id) ?? [])),
      ...rest
    }
  }
}

function groupByPeriod(rows: readonly PeriodHolidayRow[]): Map<number, HolidayRow[]> {
  const byPeriod = new Map<number, HolidayRow[]>()

  for (const row of rows) {
    const forThisPeriod = byPeriod.get(row.onCallPeriodId) ?? []

    forThisPeriod.push({ date: row.date, name: row.name })
    byPeriod.set(row.onCallPeriodId, forThisPeriod)
  }

  return byPeriod
}

/**
 * `updateOnCallPeriod` (#491).
 *
 * Two things about the order are deliberate. The range is validated and the overlap is asked about
 * before the row is looked up: an overlapping range on an
 * id that does not exist answers overlap, not "not found". And the holidays outside the new range are
 * pruned after the save, in the same call, so shortening a period cannot leave a holiday stranded on a
 * day it no longer covers.
 *
 * The save and the prune run inside one transaction: a
 * failure between them would otherwise leave the new range stored and the holidays that fall outside
 * it still attached.
 */
export function updateOnCallPeriod(
  periods: PeriodUpdater,
  holidays: UpdateHolidayStore,
  transactions: TransactionRunner
) {
  return (input: OnCallPeriodUpdate): OnCallPeriod => {
    const start = parseLocalDateTime(input.startDateTime)
    const end = parseLocalDateTime(input.endDateTime)

    validateOnCallPeriod(start, end)

    if (periods.existsOverlapping(input.startDateTime, input.endDateTime, input.id)) {
      throw new OnCallPeriodOverlapError()
    }

    return transactions.transaction(() => {
      const existing = periods.findById(input.id)

      if (existing === undefined) {
        throw new OnCallPeriodNotFoundError(input.id)
      }

      periods.update(existing.id, {
        startDateTime: formatLocalDateTime(start),
        endDateTime: formatLocalDateTime(end)
      })

      const saved = periods.findById(existing.id)

      if (saved === undefined) {
        throw new Error(`on-call period ${existing.id} is missing right after it was updated`)
      }

      holidays.deleteOutOfRange(saved.id, formatLocalDate(start.date), formatLocalDate(end.date))

      return toPeriodResponse(saved, holidays.findByPeriodId(saved.id))
    })
  }
}

/**
 * `getHolidays` (#492): the missing period is a refusal with its id, and the stored set answers in
 * date order because that is the order the repository reads it
 * in — the screen shows a week's holidays as a calendar, not as the order rows happened to arrive.
 *
 * The interfaces are defined above, because the detail body and this operation read the same two
 * things: a period to prove it exists, and the holidays attached to it.
 */
export function getHolidays(periods: PeriodFinder, holidays: PeriodHolidayReader) {
  return (input: PeriodId): Holiday[] => {
    const period = periods.findById(input.id)

    if (period === undefined) {
      throw new OnCallPeriodNotFoundError(input.id)
    }

    return holidays.findByPeriodId(period.id).map(toHolidayResponse)
  }
}

/**
 * Replaces a period's holidays (#492): the period has to exist, the set has to be one the period
 * can hold, and then the stored set is replaced whole.
 *
 * Order matters twice. The existence check runs first, before the field rules, and the field rules
 * run before the transaction, so a refused set never opens one: the previous holidays are not
 * deleted and re-inserted, they are simply left alone.
 *
 * The answer is the submitted set in the request's own order. The read is the operation that
 * answers date order, so the two differ on purpose; `holiday-replace-writes-the-new-set` submits its
 * dates out of order to keep that visible.
 */
export function replaceHolidays(periods: PeriodFinder, holidays: HolidayReplacer) {
  return (input: HolidaySet): Holiday[] => {
    const period = periods.findById(input.id)

    if (period === undefined) {
      throw new OnCallPeriodNotFoundError(input.id)
    }

    validateHolidays(input.holidays, {
      start: parseLocalDateTime(period.startDateTime).date,
      end: parseLocalDateTime(period.endDateTime).date
    })

    holidays.replaceForPeriod(period.id, input.holidays)

    return input.holidays.map(toHolidayResponse)
  }
}

/**
 * Today's answer for the menu bar (#506): the period the handover is in, or — when none is — the
 * next one. The home screen makes the same choice from its newest-first page; overlapping periods
 * are refused, so "earliest" here and "the one the page found" there cannot disagree. The tray
 * cannot ask the renderer, so it asks the store through the same use-case layer the operations use.
 */
export type OnCallStatus = 'active' | 'scheduled' | 'none'

export interface CurrentOnCall {
  readonly status: OnCallStatus
  /** The period in progress or the next one; `null` when neither exists. */
  readonly period: PeriodRow | null
}

/**
 * The list is read whole rather than paged: a store holds a handful of periods, and the menu bar
 * needs the one the clock is inside, which a newest-first page cannot promise to contain.
 */
export function currentOnCall(periods: PeriodLister, clock: Clock): () => CurrentOnCall {
  return () => {
    const now = clock.now()
    let active: { period: PeriodRow; start: ReturnType<typeof parseLocalDateTime> } | undefined
    let next: { period: PeriodRow; start: ReturnType<typeof parseLocalDateTime> } | undefined

    for (const period of periods.findAll()) {
      const start = parseLocalDateTime(period.startDateTime)
      const end = parseLocalDateTime(period.endDateTime)

      // The range is half-open, as the domain's overlap rule is: at the handover the next period is
      // active and the one that just ended is not.
      if (compareLocalDateTimes(start, now) <= 0 && compareLocalDateTimes(now, end) < 0) {
        if (active === undefined || compareLocalDateTimes(start, active.start) < 0) {
          active = { period, start }
        }
      } else if (
        compareLocalDateTimes(start, now) > 0 &&
        (next === undefined || compareLocalDateTimes(start, next.start) < 0)
      ) {
        next = { period, start }
      }
    }

    if (active !== undefined) {
      return { status: 'active', period: active.period }
    }

    if (next !== undefined) {
      return { status: 'scheduled', period: next.period }
    }

    return { status: 'none', period: null }
  }
}

/** The period operations as the handler map reads them. The calculations stay wired separately. */
export function createOnCallPeriodHandlers(
  periods: PeriodRepository,
  holidays: PeriodHolidayRepository,
  clock: Clock,
  transactions: TransactionRunner
) {
  return {
    'onCallPeriods:list': listOnCallPeriods(periods, holidays),
    'onCallPeriods:get': getOnCallPeriod(periods, holidays),
    'onCallPeriods:create': createOnCallPeriod(periods, clock),
    'onCallPeriods:update': updateOnCallPeriod(periods, holidays, transactions),
    'onCallPeriods:delete': deleteOnCallPeriod(periods),
    'onCallPeriods:getHolidays': getHolidays(periods, holidays),
    'onCallPeriods:replaceHolidays': replaceHolidays(periods, holidays)
  }
}

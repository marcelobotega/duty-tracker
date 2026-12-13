import type {
  CompensationRate,
  CompensationRateEdit,
  CompensationRateList,
  OvertimeDayType,
  RateCategory
} from '../../contract/compensation-rate'
import {
  CREATED_RATE_CATEGORY,
  boundarySlot,
  duplicateRateError,
  isSameSlot,
  storedSlot,
  validateRateInput,
  validateRatePercentage,
  type RateInput
} from '../domain/compensation-rate'
import { CompensationRateNotFoundError, ProtectedCompensationRateError } from '../domain/errors'
import { readPage, toPageRequest, type PageQuery, type Pager, type SortOrder } from './pagination'

/**
 * The compensation-rate operations (#490), one module for the resource: the table's rules —
 * which rows may be deleted, when a duplicate is refused — and the row mapping sit together.
 * The row in the strings the store keeps is declared here rather than imported from the store
 * so the use-case layer cannot reach the database (the #473 dependency rules); `store.rates`
 * satisfies the interfaces structurally.
 */
export interface RateRow {
  readonly id: number
  readonly rateCategory: RateCategory
  readonly overtimeDayType: OvertimeDayType | null
  readonly label: string
  /** `'HH:MM:SS'`, or null for a rate that covers the whole day. */
  readonly timeFrom: string | null
  readonly timeTo: string | null
  /** Exact decimal at its stored scale: `'50.0000'`. */
  readonly percentage: string
}

/** The store columns a create writes, in the names `records.ts` gives them. */
export type RateColumns = Omit<RateRow, 'id'>

/**
 * `CompensationRateResponse`, field for field. A slot leaves the column's `'HH:MM:SS'` as the
 * boundary's `'HH:mm'` — the two spellings the app keeps, bridged here and nowhere else — and the
 * percentage leaves at the scale the column keeps.
 */
export function toRateResponse(row: RateRow): CompensationRate {
  return {
    id: row.id,
    rateCategory: row.rateCategory,
    overtimeDayType: row.overtimeDayType,
    label: row.label,
    timeFrom: row.timeFrom === null ? null : boundarySlot(row.timeFrom),
    timeTo: row.timeTo === null ? null : boundarySlot(row.timeTo),
    percentage: row.percentage
  }
}

export interface RateCreator {
  findByCategoryAndOvertimeDayType(
    category: RateCategory,
    overtimeDayType: OvertimeDayType
  ): RateRow[]

  create(values: RateColumns): RateRow
}

export interface RateDeleter {
  findById(id: number): RateRow | undefined

  /** Returns whether a row was removed. */
  deleteById(id: number): boolean
}

export interface RateUpdater {
  findById(id: number): RateRow | undefined

  update(id: number, edits: { readonly label: string; readonly percentage: string }): boolean
}

/** Everything the four rate operations need; `store.rates` satisfies it. */
export interface CompensationRateRepository
  extends RateCreator, RateDeleter, RateUpdater, Pager<RateRow> {}

/**
 * `createCompensationRate` (#490) validates the input and relies on the unique column as a
 * backstop.
 *
 * The payload's rules run first (`domain/compensation-rate.ts`), then the duplicate lookup compares
 * time values, so a request's `'18:00'` collides with the column's
 * `'18:00:00'`. The insert is guarded as well: the table's `UNIQUE` index folds NULLs so it refuses
 * exactly the rows the lookup does, and a collision that got past the lookup (a second window
 * creating at the same time) has to answer the same refusal rather than escape as `INTERNAL` with a
 * database error in it.
 */
export function createCompensationRate(rates: RateCreator) {
  return (input: RateInput): CompensationRate => {
    const validated = validateRateInput(input)

    const existing = rates.findByCategoryAndOvertimeDayType(
      CREATED_RATE_CATEGORY,
      validated.overtimeDayType
    )
    const refuseDuplicate = () =>
      duplicateRateError(validated.overtimeDayType, validated.timeFrom, validated.timeTo)

    if (existing.some((row) => isSameSlot(row, validated.timeFrom, validated.timeTo))) {
      throw refuseDuplicate()
    }

    const values: RateColumns = {
      rateCategory: CREATED_RATE_CATEGORY,
      overtimeDayType: validated.overtimeDayType,
      label: validated.label,
      timeFrom: storedSlot(validated.timeFrom),
      timeTo: storedSlot(validated.timeTo),
      percentage: validated.percentage
    }

    let created: RateRow

    try {
      created = rates.create(values)
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw refuseDuplicate()
      }

      throw error
    }

    return toRateResponse(created)
  }
}

/**
 * The driver's message for the table's unique index, which is the only constraint a create can hit.
 * SQLite names either the table's columns or the index itself, and both carry the table's name.
 */
function isUniqueViolation(error: unknown): boolean {
  return (
    error instanceof Error &&
    error.message.includes('UNIQUE constraint failed') &&
    error.message.includes('compensation_rate')
  )
}

/**
 * `updateCompensationRate` (#490): the percentage and label are the only editable values — the slot,
 * its day type and category are what
 * the row is.
 *
 * The percentage rule runs before the lookup: an invalid payload on
 * a table with no such row answers the field rule, not the missing rate.
 */
export function updateCompensationRate(rates: RateUpdater) {
  return (input: CompensationRateEdit): CompensationRate => {
    const percentage = validateRatePercentage(input.percentage)
    const existing = rates.findById(input.id)

    if (existing === undefined) {
      throw new CompensationRateNotFoundError(`Rate not found: ${input.id}`)
    }

    rates.update(existing.id, { label: input.label, percentage })

    const saved = rates.findById(existing.id)

    if (saved === undefined) {
      throw new Error(`compensation rate ${existing.id} is missing right after it was updated`)
    }

    return toRateResponse(saved)
  }
}

/**
 * `deleteCompensationRate` (#490) answers with nothing.
 *
 * Only `OVERTIME_ALLOWANCE` rows may go; the three base rates are the whole calculation's inputs and
 * are refused by id. A delete of a row that does not exist answers the not-found code the update
 * uses. A missing rate returns a not-found refusal the window can show.
 */
export function deleteCompensationRate(rates: RateDeleter) {
  return (input: { readonly id: number }): void => {
    const rate = rates.findById(input.id)

    if (rate === undefined) {
      throw new CompensationRateNotFoundError(`Rate not found: ${input.id}`)
    }

    if (rate.rateCategory !== 'OVERTIME_ALLOWANCE') {
      throw new ProtectedCompensationRateError(rate.id)
    }

    rates.deleteById(rate.id)
  }
}

/**
 * The sortable-field whitelist.
 * A field that is not here is refused by `pagination.ts`, never silently dropped.
 */
export const SORTABLE_FIELDS = [
  'id',
  'rateCategory',
  'overtimeDayType',
  'label',
  'timeFrom',
  'timeTo',
  'percentage'
] as const

/** The seed's order: base rates first. */
export const DEFAULT_SORT: readonly SortOrder[] = [{ field: 'id', direction: 'ASC' }]

/**
 * `listCompensationRates` (#490).
 *
 * Unlike the period list, this one gets no `id ASC` tie-breaker:
 * one here, so a page sorted on a column with ties is ordered however the store answers. A fixture
 * that wants a stable order has to name the second key in its `sort`, as the goldens do.
 */
export function listCompensationRates(rates: Pager<RateRow>) {
  return (input: PageQuery): CompensationRateList => {
    const request = toPageRequest(input, {
      sortableFields: SORTABLE_FIELDS,
      defaultSort: DEFAULT_SORT
    })
    const { rows, ...page } = readPage(rates, request)

    return { content: rows.map(toRateResponse), ...page }
  }
}

/** The rate operations as the handler map reads them, wired to one repository. */
export function createCompensationRateHandlers(rates: CompensationRateRepository) {
  return {
    'compensationRates:list': listCompensationRates(rates),
    'compensationRates:create': createCompensationRate(rates),
    'compensationRates:update': updateCompensationRate(rates),
    'compensationRates:delete': deleteCompensationRate(rates)
  }
}

import type { Database } from '../database'
import { orderBy, type Sort, type SortableColumn } from './sorting'
import type {
  CompensationRateEdits,
  CompensationRateInsert,
  CompensationRateRecord,
  OvertimeDayType,
  RateCategory
} from '../records'

/** The field names are the API's (`timeFrom`); `SORT_COLUMNS` maps them to the table's. */
export interface CompensationRatePage {
  readonly limit: number
  readonly offset: number
  readonly sorts: readonly Sort[]
}

export interface CompensationRateRepository {
  /** Every rate, in id order: the three base rates first, then the allowance rows. */
  findAll(): CompensationRateRecord[]

  findById(id: number): CompensationRateRecord | undefined

  findByCategory(category: RateCategory): CompensationRateRecord[]

  /** The app lookup the create validator runs: one day type's allowance slots. */
  findByCategoryAndOvertimeDayType(
    category: RateCategory,
    overtimeDayType: OvertimeDayType
  ): CompensationRateRecord[]

  /** One page, in the order asked for. The caller has already resolved and validated the sorts. */
  findPage(page: CompensationRatePage): CompensationRateRecord[]

  /** Every row, for `totalElements` and `totalPages`. */
  count(): number

  /** Inserts the rate and returns it as stored, including the id the database assigned. */
  create(values: CompensationRateInsert): CompensationRateRecord

  /** Rewrites the label and the percentage; the slot, its day type and its category stay. */
  update(id: number, edits: CompensationRateEdits): boolean

  /** Deletes the rate; the unique index is what makes the slot available again. */
  deleteById(id: number): boolean
}

const COLUMNS = `id,
  rate_category     AS rateCategory,
  overtime_day_type AS overtimeDayType,
  label,
  time_from         AS timeFrom,
  time_to           AS timeTo,
  percentage`

// Id order, which is the order the seed wrote the rows in - the base rates first, then the 24
// weekday slots from midnight, then Saturday's, then Sunday/holiday's. A screen that wants another
// order sorts the list it already has.
const ORDER = 'ORDER BY id'

/**
 * The columns the whitelist's field names map to, and how each one has to be compared to reproduce
 * list ordering on the typed column rather than on the stored text.
 *
 * - `percentage` is NUMERIC in the database and TEXT here: as text, `'75.0000'` sorts above `'100.0000'`,
 *   so the expression casts it. REAL is exact for ordering at this column's scale and range.
 * - the nullable columns order NULLs where the database put them (`sorting.ts` says how), which SQLite's
 *   bare ORDER BY gets backwards for ASC — the base rates would show it.
 */
const SORT_COLUMNS: Record<string, SortableColumn> = {
  id: { expression: 'id' },
  rateCategory: { expression: 'rate_category' },
  overtimeDayType: { expression: 'overtime_day_type', nullable: true },
  label: { expression: 'label' },
  timeFrom: { expression: 'time_from', nullable: true },
  timeTo: { expression: 'time_to', nullable: true },
  percentage: { expression: 'CAST(percentage AS REAL)' }
}

export function createCompensationRateRepository(database: Database): CompensationRateRepository {
  const repository: CompensationRateRepository = {
    findAll: () =>
      database.all<CompensationRateRecord>(
        `SELECT ${COLUMNS} FROM compensation_rate ${ORDER}`
      ),

    findById: (id) =>
      database.get<CompensationRateRecord>(
        `SELECT ${COLUMNS} FROM compensation_rate WHERE id = ?`,
        id
      ),

    findByCategory: (category) =>
      database.all<CompensationRateRecord>(
        `SELECT ${COLUMNS} FROM compensation_rate WHERE rate_category = ? ${ORDER}`,
        category
      ),

    findByCategoryAndOvertimeDayType: (category, overtimeDayType) =>
      database.all<CompensationRateRecord>(
        `SELECT ${COLUMNS} FROM compensation_rate
          WHERE rate_category = ? AND overtime_day_type = ?
          ${ORDER}`,
        category,
        overtimeDayType
      ),

    findPage: ({ limit, offset, sorts }) =>
      database.all<CompensationRateRecord>(
        `SELECT ${COLUMNS} FROM compensation_rate
          ORDER BY ${orderBy(sorts, SORT_COLUMNS, 'compensation_rate')} LIMIT ? OFFSET ?`,
        limit,
        offset
      ),

    count: () =>
      database.get<{ total: number }>('SELECT COUNT(*) AS total FROM compensation_rate')?.total ??
      0,

    create(values) {
      const { lastInsertRowid } = database.run(
        `INSERT INTO compensation_rate
           (rate_category, overtime_day_type, label, time_from, time_to, percentage)
         VALUES (?, ?, ?, ?, ?, ?)`,
        values.rateCategory,
        values.overtimeDayType,
        values.label,
        values.timeFrom,
        values.timeTo,
        values.percentage
      )

      const created = repository.findById(lastInsertRowid)

      if (created === undefined) {
        throw new Error(`compensation rate ${lastInsertRowid} is missing right after it was inserted`)
      }

      return created
    },

    update(id, edits) {
      const { changes } = database.run(
        'UPDATE compensation_rate SET label = ?, percentage = ? WHERE id = ?',
        edits.label,
        edits.percentage,
        id
      )

      return changes > 0
    },

    deleteById(id) {
      const { changes } = database.run('DELETE FROM compensation_rate WHERE id = ?', id)

      return changes > 0
    }
  }

  return repository
}

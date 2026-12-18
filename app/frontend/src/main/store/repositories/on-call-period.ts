import type { Database } from '../database'
import type { OnCallPeriodRecord, OnCallPeriodValues } from '../records'
import { orderBy, type Sort } from './sorting'

/** The editable columns of a period; `createdAt` is the row's own history. */
export type OnCallPeriodEdits = Pick<OnCallPeriodValues, 'startDateTime' | 'endDateTime'>

/** The field names are the API's (`startDateTime`); `SORT_COLUMNS` maps them to the table's. */
export interface OnCallPeriodPage {
  readonly limit: number
  readonly offset: number
  readonly sorts: readonly Sort[]
}

export interface OnCallPeriodRepository {
  findAll(): OnCallPeriodRecord[]
  findById(id: number): OnCallPeriodRecord | undefined

  /** One page, in the order asked for. The caller has already resolved and validated the sorts. */
  findPage(page: OnCallPeriodPage): OnCallPeriodRecord[]

  /** Every row, for `totalElements` and `totalPages`. */
  count(): number

  /** Inserts the period and returns it as stored, including the id the database assigned. */
  create(values: OnCallPeriodValues): OnCallPeriodRecord

  /** Rewrites the range; the row's creation time stays as it was. */
  update(id: number, values: OnCallPeriodEdits): boolean

  /**
   * The app query `p.startDateTime < :end AND p.endDateTime > :start`, with the row under update
   * excluded. The bounds are strict, so two periods that share a boundary do not overlap.
   */
  existsOverlapping(start: string, end: string, excludeId: number | null): boolean

  /** Deletes the period; its holidays and incidents go with it through the cascade. */
  deleteById(id: number): boolean
}

const COLUMNS = `id,
  start_date_time AS startDateTime,
  end_date_time   AS endDateTime,
  created_at      AS createdAt`

const SORT_COLUMNS: Record<string, string> = {
  id: 'id',
  startDateTime: 'start_date_time',
  endDateTime: 'end_date_time',
  createdAt: 'created_at'
}

export function createOnCallPeriodRepository(database: Database): OnCallPeriodRepository {
  const repository: OnCallPeriodRepository = {
    findAll: () =>
      database.all<OnCallPeriodRecord>(
        `SELECT ${COLUMNS} FROM on_call_period ORDER BY start_date_time, id`
      ),

    findById: (id) =>
      database.get<OnCallPeriodRecord>(`SELECT ${COLUMNS} FROM on_call_period WHERE id = ?`, id),

    findPage: ({ limit, offset, sorts }) =>
      database.all<OnCallPeriodRecord>(
        `SELECT ${COLUMNS} FROM on_call_period
          ORDER BY ${orderBy(sorts, SORT_COLUMNS, 'on_call_period')} LIMIT ? OFFSET ?`,
        limit,
        offset
      ),

    count: () =>
      database.get<{ total: number }>('SELECT COUNT(*) AS total FROM on_call_period')?.total ?? 0,

    create(values) {
      const { lastInsertRowid } = database.run(
        `INSERT INTO on_call_period (start_date_time, end_date_time, created_at) VALUES (?, ?, ?)`,
        values.startDateTime,
        values.endDateTime,
        values.createdAt
      )

      const created = repository.findById(lastInsertRowid)

      if (created === undefined) {
        throw new Error(`on-call period ${lastInsertRowid} is missing right after it was inserted`)
      }

      return created
    },

    update(id, values) {
      const { changes } = database.run(
        'UPDATE on_call_period SET start_date_time = ?, end_date_time = ? WHERE id = ?',
        values.startDateTime,
        values.endDateTime,
        id
      )

      return changes > 0
    },

    existsOverlapping: (start, end, excludeId) =>
      database.get<{ overlapping: number }>(
        `SELECT EXISTS (
           SELECT 1 FROM on_call_period
           WHERE start_date_time < ? AND end_date_time > ? AND (? IS NULL OR id <> ?)
         ) AS overlapping`,
        end,
        start,
        excludeId,
        excludeId
      )?.overlapping === 1,

    deleteById(id) {
      const { changes } = database.run('DELETE FROM on_call_period WHERE id = ?', id)

      return changes > 0
    }
  }

  return repository
}

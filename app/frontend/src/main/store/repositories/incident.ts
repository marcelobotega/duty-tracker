import type { Database } from '../database'
import type { IncidentRecord, IncidentValues } from '../records'
import { orderBy, type Sort } from './sorting'

/** The field names are the API's (`startDateTime`); `SORT_COLUMNS` maps them to the table's. */
export interface IncidentPage {
  readonly limit: number
  readonly offset: number
  readonly sorts: readonly Sort[]
  /** One period's incidents, or every incident in the store when null (the app filter's absence). */
  readonly onCallPeriodId: number | null
}

export interface IncidentRepository {
  findByPeriodId(periodId: number): IncidentRecord[]
  findById(id: number): IncidentRecord | undefined

  /** One page, in the order asked for. The caller has already resolved and validated the sorts. */
  findPage(page: IncidentPage): IncidentRecord[]

  /** Every row, or one period's rows, for `totalElements` and `totalPages`. */
  count(onCallPeriodId: number | null): number

  /** Inserts the incident and returns it as stored, including the id the database assigned. */
  create(values: Omit<IncidentRecord, 'id'>): IncidentRecord

  /** Rewrites the editable columns; the period and the creation time stay as they were. */
  update(id: number, values: IncidentValues): boolean

  /**
   * The app query `i.startDateTime < :end AND i.endDateTime > :start`, with the row under update
   * excluded. The bounds are strict, so two incidents that share a boundary do not overlap.
   */
  existsOverlapping(
    onCallPeriodId: number,
    start: string,
    end: string,
    excludeId: number | null
  ): boolean

  deleteById(id: number): boolean
}

const COLUMNS = `id,
  on_call_period_id AS onCallPeriodId,
  name,
  start_date_time   AS startDateTime,
  end_date_time     AS endDateTime,
  created_at        AS createdAt`

const SORT_COLUMNS: Record<string, string> = {
  id: 'id',
  onCallPeriodId: 'on_call_period_id',
  name: 'name',
  startDateTime: 'start_date_time',
  endDateTime: 'end_date_time',
  createdAt: 'created_at'
}

export function createIncidentRepository(database: Database): IncidentRepository {
  const repository: IncidentRepository = {
    // `id` is the secondary key: two incidents starting in the same minute would otherwise list in
    // whatever order the store returns them, and the report (#496) groups the rows it reads;
    // insertion order is the order the database returned for the ties this app can produce.
    findByPeriodId: (periodId) =>
      database.all<IncidentRecord>(
        `SELECT ${COLUMNS} FROM incident WHERE on_call_period_id = ? ORDER BY start_date_time, id`,
        periodId
      ),

    findById: (id) =>
      database.get<IncidentRecord>(`SELECT ${COLUMNS} FROM incident WHERE id = ?`, id),

    findPage: ({ limit, offset, sorts, onCallPeriodId }) =>
      database.all<IncidentRecord>(
        `SELECT ${COLUMNS} FROM incident
          WHERE (? IS NULL OR on_call_period_id = ?)
          ORDER BY ${orderBy(sorts, SORT_COLUMNS, 'incident')} LIMIT ? OFFSET ?`,
        onCallPeriodId,
        onCallPeriodId,
        limit,
        offset
      ),

    count: (onCallPeriodId) =>
      database.get<{ total: number }>(
        'SELECT COUNT(*) AS total FROM incident WHERE (? IS NULL OR on_call_period_id = ?)',
        onCallPeriodId,
        onCallPeriodId
      )?.total ?? 0,

    create(values) {
      const { lastInsertRowid } = database.run(
        `INSERT INTO incident (on_call_period_id, name, start_date_time, end_date_time, created_at)
         VALUES (?, ?, ?, ?, ?)`,
        values.onCallPeriodId,
        values.name,
        values.startDateTime,
        values.endDateTime,
        values.createdAt
      )

      const created = repository.findById(lastInsertRowid)

      if (created === undefined) {
        throw new Error(`incident ${lastInsertRowid} is missing right after it was inserted`)
      }

      return created
    },

    update(id, values) {
      const { changes } = database.run(
        `UPDATE incident SET name = ?, start_date_time = ?, end_date_time = ? WHERE id = ?`,
        values.name,
        values.startDateTime,
        values.endDateTime,
        id
      )

      return changes > 0
    },

    existsOverlapping: (onCallPeriodId, start, end, excludeId) =>
      database.get<{ overlapping: number }>(
        `SELECT EXISTS (
           SELECT 1 FROM incident
           WHERE on_call_period_id = ?
             AND start_date_time < ?
             AND end_date_time > ?
             AND (? IS NULL OR id <> ?)
         ) AS overlapping`,
        onCallPeriodId,
        end,
        start,
        excludeId,
        excludeId
      )?.overlapping === 1,

    deleteById(id) {
      const { changes } = database.run('DELETE FROM incident WHERE id = ?', id)

      return changes > 0
    }
  }

  return repository
}

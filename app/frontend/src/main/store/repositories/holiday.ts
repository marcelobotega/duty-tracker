import type { Database } from '../database'
import type { HolidayRecord, HolidayValues } from '../records'

export interface HolidayRepository {
  findByPeriodId(periodId: number): HolidayRecord[]

  /** The holidays of several periods in one query, oldest date first, for a page of periods. */
  findByPeriodIds(periodIds: readonly number[]): HolidayRecord[]

  /** Adds one holiday and returns it as stored. A duplicate date for the period is rejected. */
  create(values: HolidayValues): HolidayRecord

  /**
   * Replaces the whole set for one period in a single transaction: the screen edits the list, not
   * the rows, so a failure halfway through must leave the previous set in place.
   */
  replaceForPeriod(periodId: number, holidays: readonly Omit<HolidayValues, 'onCallPeriodId'>[]): HolidayRecord[]

  /**
   * Drops the holidays that fall outside `[startDate, endDate]`, which is what a period update does:
   * a date the shortened period no longer covers is no longer a holiday.
   */
  deleteOutOfRange(periodId: number, startDate: string, endDate: string): void
}

const COLUMNS = `id,
  on_call_period_id AS onCallPeriodId,
  name,
  date`

export function createHolidayRepository(database: Database): HolidayRepository {
  const repository: HolidayRepository = {
    findByPeriodId: (periodId) =>
      database.all<HolidayRecord>(
        `SELECT ${COLUMNS} FROM holiday WHERE on_call_period_id = ? ORDER BY date`,
        periodId
      ),

    findByPeriodIds: (periodIds) => {
      if (periodIds.length === 0) {
        return []
      }

      const placeholders = periodIds.map(() => '?').join(', ')

      return database.all<HolidayRecord>(
        `SELECT ${COLUMNS} FROM holiday WHERE on_call_period_id IN (${placeholders}) ORDER BY date, id`,
        ...periodIds
      )
    },

    create(values) {
      const { lastInsertRowid } = database.run(
        'INSERT INTO holiday (on_call_period_id, name, date) VALUES (?, ?, ?)',
        values.onCallPeriodId,
        values.name,
        values.date
      )

      const created = database.get<HolidayRecord>(
        `SELECT ${COLUMNS} FROM holiday WHERE id = ?`,
        lastInsertRowid
      )

      if (created === undefined) {
        throw new Error(`holiday ${lastInsertRowid} is missing right after it was inserted`)
      }

      return created
    },

    replaceForPeriod(periodId, holidays) {
      database.transaction(() => {
        database.run('DELETE FROM holiday WHERE on_call_period_id = ?', periodId)

        for (const holiday of holidays) {
          database.run(
            'INSERT INTO holiday (on_call_period_id, name, date) VALUES (?, ?, ?)',
            periodId,
            holiday.name,
            holiday.date
          )
        }
      })

      return repository.findByPeriodId(periodId)
    },

    deleteOutOfRange(periodId, startDate, endDate) {
      database.run(
        'DELETE FROM holiday WHERE on_call_period_id = ? AND (date < ? OR date > ?)',
        periodId,
        startDate,
        endDate
      )
    }
  }

  return repository
}

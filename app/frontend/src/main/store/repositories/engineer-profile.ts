import type { Database } from '../database'
import type {
  EngineerProfileInsert,
  EngineerProfileRecord,
  EngineerProfileValues
} from '../records'

export interface EngineerProfileRepository {
  /** The app has one engineer, so there is one row. `undefined` only when no profile exists. */
  find(): EngineerProfileRecord | undefined

  /** Inserts the profile and returns it as stored, including the id the database assigned. */
  create(values: EngineerProfileInsert): EngineerProfileRecord

  /** Rewrites the row's editable columns. Returns false when there was no profile to update. */
  update(id: number, values: EngineerProfileValues): boolean

  /** Deletes the profile. Returns false when there was no profile with that id. */
  deleteById(id: number): boolean
}

const COLUMNS = `id,
  working_days                 AS workingDays,
  work_start_time              AS workStartTime,
  work_end_time                AS workEndTime,
  hourly_rate                  AS hourlyRate,
  standby_weekday_saturday_pct AS standbyWeekdaySaturdayPct,
  standby_sunday_holiday_pct   AS standbySundayHolidayPct,
  calendar_feed_url            AS calendarFeedUrl,
  created_at                   AS createdAt`

export function createEngineerProfileRepository(database: Database): EngineerProfileRepository {
  const repository: EngineerProfileRepository = {
    find: () =>
      database.get<EngineerProfileRecord>(
        `SELECT ${COLUMNS} FROM engineer_profile ORDER BY id LIMIT 1`
      ),

    create(values) {
      const { lastInsertRowid } = database.run(
        `INSERT INTO engineer_profile
           (working_days, work_start_time, work_end_time, hourly_rate,
            standby_weekday_saturday_pct, standby_sunday_holiday_pct, calendar_feed_url, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        values.workingDays,
        values.workStartTime,
        values.workEndTime,
        values.hourlyRate,
        values.standbyWeekdaySaturdayPct,
        values.standbySundayHolidayPct,
        values.calendarFeedUrl,
        values.createdAt
      )

      const created = database.get<EngineerProfileRecord>(
        `SELECT ${COLUMNS} FROM engineer_profile WHERE id = ?`,
        lastInsertRowid
      )

      if (created === undefined) {
        throw new Error(`engineer profile ${lastInsertRowid} is missing right after it was inserted`)
      }

      return created
    },

    update(id, values) {
      const { changes } = database.run(
        `UPDATE engineer_profile
            SET working_days = ?,
                work_start_time = ?,
                work_end_time = ?,
                hourly_rate = ?,
                standby_weekday_saturday_pct = ?,
                standby_sunday_holiday_pct = ?,
                calendar_feed_url = ?
          WHERE id = ?`,
        values.workingDays,
        values.workStartTime,
        values.workEndTime,
        values.hourlyRate,
        values.standbyWeekdaySaturdayPct,
        values.standbySundayHolidayPct,
        values.calendarFeedUrl,
        id
      )

      return changes > 0
    },

    deleteById(id) {
      const { changes } = database.run('DELETE FROM engineer_profile WHERE id = ?', id)

      return changes > 0
    }
  }

  return repository
}

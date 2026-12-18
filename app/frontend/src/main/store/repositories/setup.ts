import type { Database } from '../database'

/**
 * What the store recorded about the first run (#504), kept in `app_setting` rather than in the five
 * data tables: this is setup bookkeeping, so the stored data does not carry it.
 */
export interface SetupRecord {
  /**
   * `'YYYY-MM-DDTHH:MM'`, the Europe/Amsterdam wall-clock minute the wizard was finished or skipped
   * — or `null` when it never ran, which is every store the migrations just created.
   */
  readonly completedAt: string | null
}

export interface SetupRepository {
  read(): SetupRecord

  /** Records the minute the wizard was dealt with, replacing an earlier record. */
  complete(completedAt: string): void
}

/** The one key this build reads. A second setting is a second constant, not a shape change. */
const COMPLETED_AT = 'setup_completed_at'

export function createSetupRepository(database: Database): SetupRepository {
  return {
    read: () => ({
      completedAt:
        database.get<{ value: string }>('SELECT value FROM app_setting WHERE key = ?', COMPLETED_AT)
          ?.value ?? null
    }),

    complete(completedAt) {
      // An upsert rather than an insert: the wizard can be walked again after a reset, and a primary
      // key collision would answer an INTERNAL where the newest minute is the whole answer.
      database.run(
        `INSERT INTO app_setting (key, value) VALUES (?, ?)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
        COMPLETED_AT,
        completedAt
      )
    }
  }
}

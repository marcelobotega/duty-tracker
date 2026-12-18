import schemaSql from './migrations/001-schema.sql?raw'
import seedSql from './migrations/002-seed.sql?raw'
import rateLabelSql from './migrations/003-rate-label.sql?raw'
import setupSql from './migrations/004-setup.sql?raw'
import type { Database } from './database'

export interface Migration {
  /** 1, 2, 3, … The applied version is kept in SQLite's own `PRAGMA user_version`. */
  readonly version: number
  readonly name: string
  readonly sql: string
}

/** Every migration the app knows, in the order they are applied. */
export const MIGRATIONS: readonly Migration[] = [
  { version: 1, name: 'schema', sql: schemaSql },
  { version: 2, name: 'seed', sql: seedSql },
  { version: 3, name: 'rate-label', sql: rateLabelSql },
  { version: 4, name: 'setup', sql: setupSql }
]

export interface MigrateOptions {
  /**
   * Called once, before the first pending migration and outside its transaction. This is where the
   * database file is copied, so a failed upgrade leaves both the old file and a copy of it.
   */
  readonly beforeMigrate?: (from: number, pending: readonly Migration[]) => void
}

export interface MigrationResult {
  readonly from: number
  readonly to: number
  readonly applied: readonly Migration[]
}

/** The version the file is at: 0 for a database that has never been migrated. */
export function appliedVersion(database: Database): number {
  const row = database.get<{ user_version: number }>('PRAGMA user_version')

  return row?.user_version ?? 0
}

/**
 * Applies every migration newer than the file's `user_version`, all of them in a single
 * transaction: an upgrade either lands whole or does not touch the file. `user_version` is bumped
 * inside that same transaction, so a half-applied upgrade cannot claim a version it does not have.
 */
export function migrate(
  database: Database,
  migrations: readonly Migration[] = MIGRATIONS,
  options: MigrateOptions = {}
): MigrationResult {
  assertOrdered(migrations)

  const from = appliedVersion(database)
  const newest = migrations.at(-1)?.version ?? 0

  if (from > newest) {
    throw new Error(
      `database is at version ${from}, this build only knows ${newest}: it was written by a newer app`
    )
  }

  const pending = migrations.filter((migration) => migration.version > from)

  if (pending.length === 0) {
    return { from, to: from, applied: [] }
  }

  options.beforeMigrate?.(from, pending)

  database.transaction(() => {
    for (const migration of pending) {
      database.exec(migration.sql)
      database.exec(`PRAGMA user_version = ${migration.version}`)
    }
  })

  return { from, to: newest, applied: pending }
}

/**
 * A gap or a repeated version would silently skip a migration or apply one twice, and both are
 * invisible until a user's database is missing a column.
 */
function assertOrdered(migrations: readonly Migration[]): void {
  migrations.forEach((migration, index) => {
    if (migration.version !== index + 1) {
      throw new Error(
        `migration ${index + 1} is version ${migration.version}: migrations must be numbered 1, 2, 3, … with no gaps`
      )
    }
  })
}

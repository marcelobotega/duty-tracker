import { copyFileSync, existsSync } from 'node:fs'
import type { Database } from './database'

/**
 * Copies the database file before a migration touches it, and returns the copy's path.
 *
 * The checkpoint comes first: in WAL mode the newest committed pages live in `<file>-wal` until a
 * checkpoint moves them, so copying the `.db` alone can back up a file that is missing the very
 * rows the upgrade is about to rewrite.
 *
 * A database at version 0 holds no data worth keeping, so the first run is not backed up.
 */
export function backUpBeforeMigrating(
  database: Database,
  file: string,
  version: number
): string | undefined {
  if (version === 0 || !existsSync(file)) {
    return undefined
  }

  checkpoint(database, file)

  const backup = `${file}.v${version}.bak`
  copyFileSync(file, backup)

  return backup
}

/**
 * `PRAGMA wal_checkpoint(TRUNCATE)` reports `busy: 1` when a reader is still holding an older
 * snapshot: the pages stay in the WAL and the file about to be copied is missing them. `exec()`
 * throws that row away, so the result is read and an incomplete checkpoint aborts the upgrade
 * rather than producing a backup that silently predates the last commits.
 */
function checkpoint(database: Database, file: string): void {
  const result = database.get<{ busy: number }>('PRAGMA wal_checkpoint(TRUNCATE)')

  if (result?.busy !== 0) {
    throw new Error(
      `cannot checkpoint ${file} before migrating: another connection is reading it, so the copy would miss committed pages`
    )
  }
}

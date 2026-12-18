import { backUpBeforeMigrating } from './backup'
import type { Database } from './database'
import { migrate, MIGRATIONS } from './migrations'
import { createRepositories, type Repositories } from './repositories'
import { openSqliteDatabase } from './sqlite'

/**
 * The store as the rest of the main process sees it: an open, migrated database and the five
 * repositories that speak for it. Nothing above this file knows which driver is underneath.
 */
export interface Store extends Repositories {
  readonly database: Database
  close(): void
}

export interface OpenStoreOptions {
  /** Absolute path of the `.db` file; the platform layer picks it inside `userData`. */
  readonly file: string
}

/**
 * Opens the file, brings it to the newest schema, and hands back the repositories. Every upgrade
 * copies the file first, so a store that cannot migrate still has yesterday's database beside it.
 */
export function openStore({ file }: OpenStoreOptions): Store {
  const database = openSqliteDatabase(file)

  try {
    migrate(database, MIGRATIONS, {
      beforeMigrate: (from) => backUpBeforeMigrating(database, file, from)
    })
  } catch (error) {
    database.close()

    throw error
  }

  return {
    database,
    ...createRepositories(database),
    close: () => database.close()
  }
}

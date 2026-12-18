import { DatabaseSync, type StatementSync } from 'node:sqlite'
import type { Database, SqlParameter, Statement, WriteResult } from './database'

/**
 * The pragmas every connection gets, applied at open and never anywhere else. `foreign_keys` is off
 * by default in SQLite (the driver happens to turn it on, which is a driver detail, not a promise
 * we can lean on), and a cascade rule that is not enforced is a rule that silently leaves orphans
 * behind when a period is deleted.
 */
const OPEN_PRAGMAS = ['PRAGMA journal_mode = WAL', 'PRAGMA foreign_keys = ON'] as const

/** Opens (creating it if needed) the SQLite file the app keeps in `userData`. */
export function openSqliteDatabase(file: string): Database {
  const connection = new DatabaseSync(file)

  for (const pragma of OPEN_PRAGMAS) {
    connection.exec(pragma)
  }

  return wrapConnection(connection)
}

function wrapConnection(connection: DatabaseSync): Database {
  let depth = 0

  return {
    exec: (sql) => connection.exec(sql),
    prepare: (sql) => wrapStatement(connection.prepare(sql)),
    run: (sql, ...parameters) => wrapStatement(connection.prepare(sql)).run(...parameters),
    get: (sql, ...parameters) => wrapStatement(connection.prepare(sql)).get(...parameters),
    all: (sql, ...parameters) => wrapStatement(connection.prepare(sql)).all(...parameters),

    transaction<Result>(work: () => Result): Result {
      if (depth > 0) {
        throw new Error('transaction() cannot nest: the inner commit would end the outer transaction')
      }

      connection.exec('BEGIN')
      depth += 1

      try {
        const result = work()
        connection.exec('COMMIT')

        return result
      } catch (error) {
        connection.exec('ROLLBACK')

        throw error
      } finally {
        depth -= 1
      }
    },

    close: () => connection.close()
  }
}

/**
 * Rebuilds the driver's statement as the seam's. `lastInsertRowid` is normalised to `number` here,
 * so no repository has to decide what to do with a `bigint` primary key.
 */
function wrapStatement(prepared: StatementSync): Statement {
  return {
    run(...parameters: SqlParameter[]): WriteResult {
      const { changes, lastInsertRowid } = prepared.run(...parameters)

      return { changes: Number(changes), lastInsertRowid: Number(lastInsertRowid) }
    },

    get<Row>(...parameters: SqlParameter[]): Row | undefined {
      return prepared.get(...parameters) as unknown as Row | undefined
    },

    all<Row>(...parameters: SqlParameter[]): Row[] {
      return prepared.all(...parameters) as unknown as Row[]
    }
  }
}

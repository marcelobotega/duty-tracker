/**
 * The seam between the store and whichever SQLite driver sits underneath. Everything above this
 * file speaks these verbs; `node:sqlite` appears in exactly one module (`sqlite.ts`), which is why
 * the driver can be swapped without touching a repository or a migration.
 */

/**
 * What SQLite can bind to a placeholder. There is no `boolean`: SQLite has no boolean type, so a
 * yes/no column is a `TEXT` or an `INTEGER` and the decision is made where the column is declared.
 */
export type SqlParameter = null | number | bigint | string | Uint8Array

/** What a write reports back. Always a `number`: the driver widens to `bigint` for huge values. */
export interface WriteResult {
  readonly changes: number
  readonly lastInsertRowid: number
}

export interface Statement {
  run(...parameters: SqlParameter[]): WriteResult
  get<Row>(...parameters: SqlParameter[]): Row | undefined
  all<Row>(...parameters: SqlParameter[]): Row[]
}

export interface Database {
  /**
   * Runs a script holding several statements, with no parameters and no results. This is how a
   * migration file is applied; everything else goes through `prepare`, `run`, `get` or `all`.
   */
  exec(sql: string): void

  prepare(sql: string): Statement

  run(sql: string, ...parameters: SqlParameter[]): WriteResult
  get<Row>(sql: string, ...parameters: SqlParameter[]): Row | undefined
  all<Row>(sql: string, ...parameters: SqlParameter[]): Row[]

  /**
   * Runs `work` inside `BEGIN`/`COMMIT`, rolling back when it throws. It does not nest: a second
   * call inside a transaction would either commit the outer one or fail halfway, so it throws.
   */
  transaction<Result>(work: () => Result): Result

  close(): void
}

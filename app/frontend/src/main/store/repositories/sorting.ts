/**
 * The `ORDER BY` half every paginated repository shares: the pagination rules map an API field name
 * to a column, and only the tables' own column maps know which name is which.
 *
 * `Sort` restates `usecase/pagination.ts`'s `SortOrder` rather than importing it: the #473 layering
 * points the store at the use case's ports and never the other way round, and the two shapes are
 * structurally identical, so `store.periods.findPage` still satisfies the use case's `Pager`.
 */

export interface Sort {
  readonly field: string
  readonly direction: 'ASC' | 'DESC'
}

/**
 * A column a page may be sorted on. A plain string is the column's name; the object form adds the
 * two things some columns need:
 *
 * - an `expression`, for a column stored as TEXT that has to order by value (`percentage`);
 * - `nullable`, which restates where the database placed NULLs — last for ASC, first for DESC, the
 *   opposite of SQLite's bare `ORDER BY`.
 */
export type SortableColumn = string | { readonly expression: string; readonly nullable?: true }

/**
 * Builds the `ORDER BY` clause, and refuses anything the table does not declare: a field that got
 * past the use case's whitelist but is not a column here is a bug in that whitelist, not a request
 * the boundary let through, so it throws instead of being interpolated into the SQL as itself.
 */
export function orderBy(
  sorts: readonly Sort[],
  columns: Record<string, SortableColumn>,
  table: string
): string {
  if (sorts.length === 0) {
    throw new Error('a page needs at least one sort order; the use case supplies it')
  }

  return sorts
    .map(({ field, direction }) => {
      const column = columns[field]

      if (column === undefined) {
        throw new Error(`cannot sort on ${field}: it is not a column of ${table}`)
      }

      const expression = typeof column === 'string' ? column : column.expression
      const nullable = typeof column === 'string' ? false : column.nullable === true
      const descending = direction === 'DESC'
      const nullsOrder = descending ? ' NULLS FIRST' : ' NULLS LAST'
      const nulls = nullable ? nullsOrder : ''

      return `${expression} ${descending ? 'DESC' : 'ASC'}${nulls}`
    })
    .join(', ')
}

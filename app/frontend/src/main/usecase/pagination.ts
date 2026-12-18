import { InvalidPaginationError } from '../domain/errors'

/**
 * The query the window sends (`page`, `size`
 * and a free-text `sort`) becomes the framework-neutral page the store is asked for.
 *
 * The numeric bounds are checked here defensively, so invalid values cannot page from a negative
 * offset. The sort whitelist is checked here and nowhere else, so an unknown field fails explicitly
 * instead of being silently ignored.
 */

export const DEFAULT_PAGE = 0
export const DEFAULT_SIZE = 20
export const MAX_SIZE = 100

export type SortDirection = 'ASC' | 'DESC'

export interface SortOrder {
  readonly field: string
  readonly direction: SortDirection
}

/** The page a use case asks the store for: zero-based, and always with its sorts resolved. */
export interface PageRequest {
  readonly page: number
  readonly size: number
  readonly sorts: readonly SortOrder[]
}

/** A table that can answer one page of itself, and count all of itself. */
export interface Pager<Row> {
  findPage(query: {
    readonly limit: number
    readonly offset: number
    readonly sorts: readonly SortOrder[]
  }): Row[]

  count(): number
}

/** One page of rows, plus the computed pagination metadata. */
export interface PagedRows<Row> {
  readonly rows: readonly Row[]
  readonly page: number
  readonly size: number
  readonly totalElements: number
  readonly totalPages: number
}

/**
 * The page itself: how many rows there are, and the slice the request asks for. `totalPages` is
 * `totalPages` is 0 for an empty table rather than 1. The two paginated lists differ
 * in what they do with the rows (one attaches holidays, the other maps responses); the offset
 * arithmetic and the page envelope are the same, so they live here once.
 */
export function readPage<Row>(pager: Pager<Row>, request: PageRequest): PagedRows<Row> {
  const totalElements = pager.count()

  return {
    rows: pager.findPage({
      limit: request.size,
      offset: request.page * request.size,
      sorts: request.sorts
    }),
    page: request.page,
    size: request.size,
    totalElements,
    totalPages: Math.ceil(totalElements / request.size)
  }
}

export interface PaginationRules {
  /** Exactly the fields a query may sort on; nothing else is accepted. */
  readonly sortableFields: readonly string[]
  /** Applied when the query names no sort at all. */
  readonly defaultSort: readonly SortOrder[]
}

export interface PageQuery {
  readonly page?: number
  readonly size?: number
  readonly sort?: string
}

export function toPageRequest(query: PageQuery, rules: PaginationRules): PageRequest {
  const page = query.page ?? DEFAULT_PAGE
  const size = query.size ?? DEFAULT_SIZE

  if (page < 0) {
    throw new InvalidPaginationError('Page index must be zero or positive.')
  }

  if (size < 1) {
    throw new InvalidPaginationError('Page size must be at least 1.')
  }

  if (size > MAX_SIZE) {
    throw new InvalidPaginationError(`Page size must not exceed ${MAX_SIZE}.`)
  }

  const sorts =
    query.sort === undefined || query.sort.trim() === ''
      ? rules.defaultSort
      : parseSort(query.sort, rules.sortableFields)

  return { page, size, sorts }
}

/**
 * A page sorted on a column with ties has no defined order
 * without one, so `id ASC` is appended unless the query already sorts by id. Two periods of the
 * same length must not swap places between two requests for the same page.
 */
export function withIdTieBreaker(request: PageRequest): PageRequest {
  if (request.sorts.some((order) => order.field === 'id')) {
    return request
  }

  return { ...request, sorts: [...request.sorts, { field: 'id', direction: 'ASC' }] }
}

/** Parses `field`, `-field`, `field,asc|desc` and semicolon-separated sort specifications. */
function parseSort(sort: string, sortableFields: readonly string[]): SortOrder[] {
  const orders: SortOrder[] = []

  // Keep a trailing empty spec: it is an error rather than a spec that is quietly dropped, so
  // `sort=id;` is refused, not read as `id`.
  for (const spec of sort.split(';')) {
    const token = spec.trim()

    if (token === '') {
      throw new InvalidPaginationError(
        'Invalid sort specification: empty sort field is not allowed.'
      )
    }

    orders.push(parseSortToken(token, sortableFields))
  }

  return orders
}

function parseSortToken(token: string, sortableFields: readonly string[]): SortOrder {
  let direction: SortDirection = 'ASC'
  let field = token

  if (token.startsWith('-')) {
    // Checked before the comma: `-field,desc` is the field `field,desc`, which is not in the
    // whitelist.
    direction = 'DESC'
    field = token.slice(1).trim()
  } else if (token.includes(',')) {
    const parts = token.split(',')

    if (parts.length !== 2 || parts[0].trim() === '' || parts[1].trim() === '') {
      throw new InvalidPaginationError(
        `Invalid sort specification '${token}'. Use 'field', '-field', or 'field,asc|desc'.`
      )
    }

    field = parts[0].trim()
    direction = parseDirection(parts[1].trim())
  }

  if (!sortableFields.includes(field)) {
    throw new InvalidPaginationError(
      `Unknown sort field '${field}'. Allowed fields: ${allowedFields(sortableFields)}.`
    )
  }

  return { field, direction }
}

function parseDirection(raw: string): SortDirection {
  const direction = raw.toLowerCase()

  if (direction !== 'asc' && direction !== 'desc') {
    throw new InvalidPaginationError(`Invalid sort direction '${raw}'. Use 'asc' or 'desc'.`)
  }

  return direction === 'desc' ? 'DESC' : 'ASC'
}

/** Formats the whitelist as the message spells it: sorted, with brackets. */
function allowedFields(sortableFields: readonly string[]): string {
  return `[${[...sortableFields].sort(compareText).join(', ')}]`
}

/** Lexicographic order by UTF-16 code unit: the default `sort()` order, spelled out. */
function compareText(left: string, right: string): number {
  return (left < right ? -1 : 0) + (left > right ? 1 : 0)
}

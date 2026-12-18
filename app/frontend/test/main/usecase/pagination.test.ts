import { describe, expect, it } from 'vitest'
import {
  DEFAULT_PAGE,
  DEFAULT_SIZE,
  MAX_SIZE,
  toPageRequest,
  withIdTieBreaker
} from '../../../src/main/usecase/pagination'

const RULES = {
  sortableFields: ['id', 'startDateTime', 'endDateTime', 'createdAt'],
  defaultSort: [{ field: 'startDateTime', direction: 'DESC' }] as const
}

const request = (query: { page?: number; size?: number; sort?: string }) =>
  toPageRequest(query, RULES)

describe('toPageRequest', () => {
  it('answers the app defaults when the query names nothing', () => {
    expect(request({})).toEqual({ page: DEFAULT_PAGE, size: DEFAULT_SIZE, sorts: RULES.defaultSort })
    expect([DEFAULT_PAGE, DEFAULT_SIZE]).toEqual([0, 20])
  })

  it('applies the default sort when `sort` is blank', () => {
    expect(request({ sort: '   ' }).sorts).toEqual(RULES.defaultSort)
  })

  it('reads a bare field as ascending', () => {
    expect(request({ sort: 'id' }).sorts).toEqual([{ field: 'id', direction: 'ASC' }])
  })

  it('reads a leading minus as descending', () => {
    expect(request({ sort: '-endDateTime' }).sorts).toEqual([
      { field: 'endDateTime', direction: 'DESC' }
    ])
  })

  it('reads the spelled-out direction in either case', () => {
    expect(request({ sort: 'startDateTime,desc' }).sorts).toEqual([
      { field: 'startDateTime', direction: 'DESC' }
    ])
    expect(request({ sort: 'startDateTime, ASC' }).sorts).toEqual([
      { field: 'startDateTime', direction: 'ASC' }
    ])
  })

  it('reads several specs separated by semicolons, in order', () => {
    expect(request({ sort: 'createdAt,desc;id' }).sorts).toEqual([
      { field: 'createdAt', direction: 'DESC' },
      { field: 'id', direction: 'ASC' }
    ])
  })

  it('refuses a field that is not in the whitelist, naming the list', () => {
    expect(() => request({ sort: 'bogus' })).toThrow(
      "Unknown sort field 'bogus'. Allowed fields: [createdAt, endDateTime, id, startDateTime]."
    )
  })

  it('treats everything after a leading minus as the field', () => {
    // `-endDateTime,desc` is not "endDateTime descending": the minus is read first, so the field is
    // the text after it.
    expect(() => request({ sort: '-endDateTime,desc' })).toThrow(
      "Unknown sort field 'endDateTime,desc'. Allowed fields: [createdAt, endDateTime, id, startDateTime]."
    )
  })

  it('refuses a direction that is neither asc nor desc, quoting it as written', () => {
    expect(() => request({ sort: 'id,UP' })).toThrow(
      "Invalid sort direction 'UP'. Use 'asc' or 'desc'."
    )
  })

  it('refuses an empty spec, including one a trailing semicolon leaves behind', () => {
    const message = 'Invalid sort specification: empty sort field is not allowed.'

    expect(() => request({ sort: 'id;' })).toThrow(message)
    expect(() => request({ sort: 'id;;endDateTime' })).toThrow(message)
  })

  it('refuses a comma spec with a missing half', () => {
    const message =
      "Invalid sort specification 'id,'. Use 'field', '-field', or 'field,asc|desc'."

    expect(() => request({ sort: 'id,' })).toThrow(message)
    expect(() => request({ sort: ',asc' })).toThrow(
      "Invalid sort specification ',asc'. Use 'field', '-field', or 'field,asc|desc'."
    )
  })

  it('refuses the numeric bounds the app binding refused', () => {
    expect(() => request({ page: -1 })).toThrow('Page index must be zero or positive.')
    expect(() => request({ size: 0 })).toThrow('Page size must be at least 1.')
    expect(() => request({ size: MAX_SIZE + 1 })).toThrow(
      `Page size must not exceed ${MAX_SIZE}.`
    )
  })
})

describe('withIdTieBreaker', () => {
  it('appends id ascending, so two periods with the same start do not swap places', () => {
    expect(withIdTieBreaker(request({}))).toEqual({
      page: 0,
      size: 20,
      sorts: [
        { field: 'startDateTime', direction: 'DESC' },
        { field: 'id', direction: 'ASC' }
      ]
    })
  })

  it('leaves a query that already sorts by id alone', () => {
    const sorted = request({ sort: '-id' })

    expect(withIdTieBreaker(sorted)).toBe(sorted)
  })
})

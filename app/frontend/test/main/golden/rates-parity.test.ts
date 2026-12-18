import { describe, expect, it } from 'vitest'
import type { ErrorCode } from '../../../src/contract/result'
import { fixedClock } from '../../../src/main/domain/clock'
import { fixtureNames, readFixture, replayFixture } from './replay'

/** The instant every golden fixture is replayed with. */
const FIXTURE_CLOCK = fixedClock('2026-01-05T13:00:00Z')

interface Case {
  readonly fixture: string
  /** The code the envelope has to carry when the fixture records a refusal; absent for a 2xx. */
  readonly code?: ErrorCode
  /**
    * The input a refusal names when the operation includes that detail. The fixture records only
    * `detail`, so there is no field to compare.
   */
  readonly field?: string
}

/**
 * Every compensation-rate fixture, one line each. The fixture stores a status and problem detail;
 * the operation returns the same message under an error code, and this table records that mapping.
 */
const CASES: readonly Case[] = [
  { fixture: 'rates-create-a-new-allowance-slot' },
  {
    fixture: 'rates-create-refuses-a-duplicate-slot',
    code: 'DUPLICATE_COMPENSATION_RATE'
  },
  {
    fixture: 'rates-create-refuses-a-missing-day-type',
    code: 'INVALID_COMPENSATION_RATE',
    field: 'overtimeDayType'
  },
  { fixture: 'rates-delete-answers-no-content' },
  {
    fixture: 'rates-delete-refuses-a-protected-rate',
    code: 'PROTECTED_COMPENSATION_RATE'
  },
  { fixture: 'rates-list-default-page' },
  { fixture: 'rates-list-last-page' },
  { fixture: 'rates-list-sorted-by-percentage-desc' },
  { fixture: 'rates-list-sorted-by-time-from' },
  {
    fixture: 'rates-list-unknown-sort-field-is-refused',
    code: 'INVALID_PAGINATION'
  },
  {
    fixture: 'rates-update-refuses-a-missing-rate',
    code: 'COMPENSATION_RATE_MISSING'
  },
  { fixture: 'rates-update-writes-the-percentage-and-label' }
]

interface GoldenRateBody {
  readonly percentage: number
  readonly timeFrom: string | null
  readonly timeTo: string | null
}

/**
 * The rate body from the fixture, normalized to the text the operation returns.
 *
 * Two deliberate formatting differences:
 *
 * - a percentage fixture carries the request's own scale on a create or update (`62.5`) and the
 *   column's on a read (`50.0000`). The contract returns each value at scale 4, so the fixture's
 *   numbers are restored to scale 4 before the two are compared. The value is what the fixture
 *   proves; the scale is part of the contract.
 * - a slot fixture carries a time with seconds (`'00:00:00'`) and the operation returns the
 *   boundary's `'HH:mm'`, because the settings screen edits minutes. The stored value and its order
 *   are what the fixture proves.
 */
function toAppForm(body: unknown): unknown {
  const page = body as { readonly content?: readonly GoldenRateBody[] }

  if (Array.isArray(page.content)) {
    return { ...page, content: page.content.map(rateToAppForm) }
  }

  return rateToAppForm(body as GoldenRateBody)
}

function rateToAppForm(rate: GoldenRateBody): unknown {
  return {
    ...rate,
    timeFrom: rate.timeFrom === null ? null : minutes(rate.timeFrom),
    timeTo: rate.timeTo === null ? null : minutes(rate.timeTo),
    percentage: rate.percentage.toFixed(4)
  }
}

function minutes(time: string): string {
  return time.slice(0, 5)
}

describe('the compensation-rate golden fixtures', () => {
  it('replays every rate fixture in the directory', () => {
    // A fixture nobody replays is not an oracle: adding one to `fixtures/golden/` has to add a line
    // here, and this is what says so.
    expect(CASES.map(({ fixture }) => fixture).sort()).toEqual(fixtureNames('rates-'))
  })

  for (const { fixture, code, field } of CASES) {
    it(`reproduces ${fixture}`, async () => {
      const golden = readFixture(fixture)
      const result = await replayFixture(golden, FIXTURE_CLOCK)

      if (golden.expected.status < 400) {
        // A 204 has no body; the envelope says the operation answered nothing, as `z.void()` does.
        const data = golden.expected.body === null ? undefined : toAppForm(golden.expected.body)

        expect(result).toEqual({ ok: true, data })

        return
      }

      if (result.ok) {
        throw new Error(
          `${fixture} recorded a refusal, but the operation answered ${JSON.stringify(result.data)}`
        )
      }

      const message = (golden.expected.body as { detail: string }).detail

      expect(result.error).toEqual({
        code,
        message,
        ...(field === undefined ? {} : { details: [{ field, message }] })
      })
    })
  }
})

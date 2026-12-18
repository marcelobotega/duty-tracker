import { describe, expect, it } from 'vitest'
import { fixedClock } from '../../../src/main/domain/clock'
import { fixtureNames, readFixture, replayFixture } from './replay'

/** The instant every golden fixture is replayed with. */
const FIXTURE_CLOCK = fixedClock('2026-01-05T13:00:00Z')

interface GoldenEarningsBody {
  readonly grandTotal: number
  readonly standbyLines: readonly { readonly hours: number; readonly amount: number }[]
  readonly incidentLines: readonly { readonly subtotal: number }[]
}

/**
 * The earnings fixtures (#494). Standby hours leave at scale 4 and every money figure at scale 2;
 * the fixture stores them as JSON numbers, so each is restored to its column's scale before the two
 * are compared. The scale is what those fixtures prove — a float that printed `15` for `15.0000`
 * would not be the contract response.
 */
function toAppForm(body: unknown): unknown {
  const earnings = body as GoldenEarningsBody

  return {
    ...earnings,
    grandTotal: earnings.grandTotal.toFixed(2),
    standbyLines: earnings.standbyLines.map((line) => ({
      ...line,
      hours: line.hours.toFixed(4),
      amount: line.amount.toFixed(2)
    })),
    incidentLines: earnings.incidentLines.map((line) => ({
      ...line,
      subtotal: line.subtotal.toFixed(2)
    }))
  }
}

describe('the earnings golden fixtures', () => {
  const fixtures = fixtureNames('earnings-')

  it('has a fixture for every earnings rule the oracle describes', () => {
    expect(fixtures).toEqual([
      'earnings-rounds-each-entry-before-summing',
      'earnings-standby-plus-overtime',
      'earnings-sunday-only-period'
    ])
  })

  for (const fixture of fixtures) {
    it(`reproduces ${fixture}`, async () => {
      const golden = readFixture(fixture)
      const result = await replayFixture(golden, FIXTURE_CLOCK)

      expect(result).toEqual({ ok: true, data: toAppForm(golden.expected.body) })
    })
  }
})

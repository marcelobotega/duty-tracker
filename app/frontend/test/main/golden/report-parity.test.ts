import { describe, expect, it } from 'vitest'
import { fixedClock } from '../../../src/main/domain/clock'
import { fixtureNames, readFixture, replayFixture } from './replay'

/** The instant every golden fixture is replayed with. */
const FIXTURE_CLOCK = fixedClock('2026-01-05T13:00:00Z')

interface GoldenReportBody {
  readonly standbyLines: readonly { readonly hours: number }[]
  readonly overtimeLines: readonly {
    readonly hours: number
    readonly allowancePercentage: number | null
  }[]
}

/**
 * The report fixtures (#496). The body already has the contract's ids, strings and flags, except
 * the decimals, which the fixture stores as JSON numbers and the operation returns at their columns'
 * scale: standby hours at scale 4, the grouped hours at scale 4 and the allowance percentage at the
 * rate column's scale, `'35.0000'`. The scale is part of what these fixtures prove, so each number is
 * restored to it before the two are compared.
 */
function toAppForm(body: unknown): unknown {
  const report = body as GoldenReportBody

  return {
    ...report,
    standbyLines: report.standbyLines.map((line) => ({ ...line, hours: line.hours.toFixed(4) })),
    overtimeLines: report.overtimeLines.map((line) => ({
      ...line,
      hours: line.hours.toFixed(4),
      allowancePercentage:
        line.allowancePercentage === null ? null : line.allowancePercentage.toFixed(4)
    }))
  }
}

describe('the report golden fixtures', () => {
  const fixtures = fixtureNames('report-')

  it('has a fixture for every report rule listed here', () => {
    expect(fixtures).toEqual([
      'report-empty-period',
      'report-full-week-with-holiday-and-incidents',
      'report-merges-overtime-lines-of-the-same-slot'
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

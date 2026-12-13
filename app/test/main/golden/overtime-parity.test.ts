import { describe, expect, it } from 'vitest'
import { fixedClock } from '../../../src/main/domain/clock'
import { fixtureNames, readFixture, replayFixture } from './replay'

/** The instant every golden fixture is replayed with. */
const FIXTURE_CLOCK = fixedClock('2026-01-05T13:00:00Z')

interface GoldenOvertimeEntry {
  readonly overtimeHours: number | null
  readonly allowanceHours: number | null
  readonly allowancePercentage: number | null
  readonly date: string
  readonly timeFrom: string
  readonly timeTo: string
  readonly isAllowanceEntry: boolean
}

interface GoldenOvertimeBody {
  readonly incidentId: number
  readonly entries: readonly GoldenOvertimeEntry[]
}

/** A fixture decimal normalized to the contract's text: `1` is `'1.0000'`, and absence stays `null`. */
function toAppForm(body: unknown): unknown {
  const overtime = body as GoldenOvertimeBody

  return {
    ...overtime,
    entries: overtime.entries.map((entry) => ({
      ...entry,
      overtimeHours: entry.overtimeHours === null ? null : entry.overtimeHours.toFixed(4),
      allowanceHours: entry.allowanceHours === null ? null : entry.allowanceHours.toFixed(4),
      allowancePercentage:
        entry.allowancePercentage === null ? null : entry.allowancePercentage.toFixed(4)
    }))
  }
}

/**
 * The overtime fixtures (#495): the incident overtime operation, one case per rule the fixture
 * describes — a per-rate-row split, rounding, the profile's own work window, midnight, a holiday and
 * the refusal.
 */
describe('the overtime golden fixtures', () => {
  const fixtures = fixtureNames('overtime-')

  it('has a fixture for every overtime rule the oracle describes', () => {
    expect(fixtures).toEqual([
      'overtime-crosses-midnight',
      'overtime-during-working-hours-is-refused',
      'overtime-on-a-holiday',
      'overtime-rounds-each-rate-row-up',
      'overtime-rounds-up-to-whole-hours',
      'overtime-saturday-two-allowance-slots',
      'overtime-uses-the-profile-work-window',
      'overtime-weekday-before-working-hours',
      'overtime-without-a-profile'
    ])
  })

  for (const fixture of fixtures) {
    it(`reproduces ${fixture}`, async () => {
      const golden = readFixture(fixture)
      const result = await replayFixture(golden, FIXTURE_CLOCK)

      if (golden.expected.status < 400) {
        expect(result).toEqual({ ok: true, data: toAppForm(golden.expected.body) })

        return
      }

      if (result.ok) {
        throw new Error(
          `${fixture} recorded a refusal, but the operation answered ${JSON.stringify(result.data)}`
        )
      }

      // The problem detail's `detail` is the app exception's message; the envelope carries the same
      // text, which is what makes the message shape comparable at all. The code is per fixture:
      // wholly-inside-working-hours refuses one way, a missing profile another.
      const refusalCodes: Record<string, string> = {
        'overtime-during-working-hours-is-refused': 'INCIDENT_DURING_WORKING_HOURS',
        'overtime-without-a-profile': 'PROFILE_MISSING'
      }

      expect(result.error).toEqual({
        code: refusalCodes[fixture],
        message: (golden.expected.body as { detail: string }).detail
      })
    })
  }
})

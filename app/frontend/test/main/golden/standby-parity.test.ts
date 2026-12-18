import { describe, expect, it } from 'vitest'
import { fixedClock } from '../../../src/main/domain/clock'
import { fixtureNames, readFixture, replayFixture } from './replay'

/** The instant every golden fixture is replayed with. */
const FIXTURE_CLOCK = fixedClock('2026-01-05T13:00:00Z')

interface GoldenDayEntry {
  readonly date: string
  readonly dayLabel: string
  readonly hours: number
  readonly rateType: string
  readonly capped: boolean
}

interface GoldenDayEntriesBody {
  readonly periodId: number
  readonly entries: readonly GoldenDayEntry[]
}

/**
 * The standby fixtures (#494). The response already has the contract's date string, label, rate type
 * and flag. The one bridge is the hours, which the fixture stores as a number (`15.0000` parses as
 * 15) and the operation returns as exact text at scale 4 — the scale is the
 * promise, so the fixture's number is restored to it before the two are compared.
 */
function toAppForm(body: unknown): unknown {
  const entries = (body as GoldenDayEntriesBody).entries

  return {
    ...(body as GoldenDayEntriesBody),
    entries: entries.map((entry) => ({ ...entry, hours: entry.hours.toFixed(4) }))
  }
}

describe('the standby day-entry golden fixtures', () => {
  const fixtures = fixtureNames('standby-')

  it('has a fixture for every standby rule the oracle describes', () => {
    expect(fixtures).toEqual([
      'standby-full-week-mon-to-fri',
      'standby-holiday-on-the-handover-monday',
      'standby-holiday-removes-the-15-hour-cap',
      'standby-part-time-tuesday-to-saturday',
      'standby-part-time-wednesday-off',
      'standby-saturday-holiday-and-sunday',
      'standby-single-day-period',
      'standby-weekend-shift-worker'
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

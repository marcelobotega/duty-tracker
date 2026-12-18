import { describe, expect, it } from 'vitest'
import type { ErrorCode } from '../../../src/contract/result'
import { fixedClock } from '../../../src/main/domain/clock'
import { fixtureNames, readFixture, replayFixture } from './replay'

/**
 * The instant every golden fixture is replayed with, read as an instant: what
 * Amsterdam's clock said then is what both builds stamp a new row with, and the fixture's `createdAt`
 * is that value.
 */
const FIXTURE_CLOCK = fixedClock('2026-01-05T13:00:00Z')

interface Case {
  readonly fixture: string
  /** The code the envelope has to carry when the fixture records a refusal; absent for a 2xx. */
  readonly code?: ErrorCode
}

/**
 * Every period fixture, one line each, with the code a refusal becomes over IPC. The fixtures record
 * a status and a problem detail; the app answers the same message under a code, and the
 * table is where that translation is written down.
 */
const CASES: readonly Case[] = [
  { fixture: 'period-create-ending-before-it-starts-is-refused', code: 'INVALID_ON_CALL_PERIOD' },
  { fixture: 'period-create-overlap-is-refused', code: 'ON_CALL_PERIOD_OVERLAP' },
  { fixture: 'period-create-shorter-than-an-hour-is-refused', code: 'INVALID_ON_CALL_PERIOD' },
  { fixture: 'period-detail-with-holidays' },
  { fixture: 'period-list-default-page' },
  { fixture: 'period-list-second-page-sorted-by-end-date' },
  { fixture: 'period-list-unknown-sort-field-is-refused', code: 'INVALID_PAGINATION' }
]

describe('the on-call period golden fixtures', () => {
  it('replays every period fixture in the directory', () => {
    // A fixture nobody replays is not an oracle: adding one to `fixtures/golden/` has to add a line
    // here, and this is what says so.
    expect(CASES.map(({ fixture }) => fixture).sort()).toEqual(fixtureNames('period-'))
  })

  for (const { fixture, code } of CASES) {
    it(`reproduces ${fixture}`, async () => {
      const golden = readFixture(fixture)
      const result = await replayFixture(golden, FIXTURE_CLOCK)

      if (golden.expected.status < 400) {
        expect(result).toEqual({ ok: true, data: golden.expected.body })

        return
      }

      if (result.ok) {
        throw new Error(`${fixture} recorded a refusal, but the operation answered ${JSON.stringify(result.data)}`)
      }

      // The problem detail's `detail` is the app exception's message; the envelope carries the same
      // text, which is what makes the message shape comparable at all.
      expect(result.error).toEqual({
        code,
        message: (golden.expected.body as { detail: string }).detail
      })
    })
  }
})

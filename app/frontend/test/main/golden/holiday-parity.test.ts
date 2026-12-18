import { describe, expect, it } from 'vitest'
import { fixedClock } from '../../../src/main/domain/clock'
import { fixtureNames, readFixture, replayFixture } from './replay'

/** The fixed instant used to replay every golden fixture; `period-parity` uses the same value. */
const FIXTURE_CLOCK = fixedClock('2026-01-05T13:00:00Z')

/**
 * The holiday operations' fixtures. Every one of them is a success: the two refusals #492 adds — a
 * date outside the period and a repeated date — are pinned by the IPC suite, not by a fixture.
 */
const CASES = [
  'holiday-list-keeps-the-stored-set',
  'holiday-replace-clears-the-set',
  'holiday-replace-writes-the-new-set'
] as const

describe('the holiday golden fixtures', () => {
  it('replays every holiday fixture in the directory', () => {
    // A fixture nobody replays is not an oracle: adding one to `fixtures/golden/` has to add a line
    // here, and this is what says so.
    expect([...CASES].sort()).toEqual(fixtureNames('holiday-'))
  })

  for (const fixture of CASES) {
    it(`reproduces ${fixture}`, async () => {
      const golden = readFixture(fixture)

      await expect(replayFixture(golden, FIXTURE_CLOCK)).resolves.toEqual({
        ok: true,
        data: golden.expected.body
      })
    })
  }
})

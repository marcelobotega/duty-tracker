import { describe, expect, it } from 'vitest'
import type { ErrorCode } from '../../../src/contract/result'
import { fixedClock } from '../../../src/main/domain/clock'
import { fixtureNames, readFixture, replayFixture } from './replay'

/** The instant every golden fixture is replayed with, as the other suites read it. */
const FIXTURE_CLOCK = fixedClock('2026-01-05T13:00:00Z')

/**
 * What the pinned clock stamps on each seeded row: `2026-01-05T14:00` in Amsterdam, in wire format.
 * The update bridge below needs it, and nothing else does.
 */
const FIXTURE_STAMP = '2026-01-05T14:00:00'

interface Case {
  readonly fixture: string
  /** The code the envelope has to carry when the fixture records a refusal; absent for a 2xx. */
  readonly code?: ErrorCode
}

/**
 * Every incident fixture, one line each. The fixture stores a status and problem detail; the
 * operation returns the same message under an error code, and this table records that mapping.
 *
 * `INVALID_INCIDENT` covers the five incident refusals. The fixture's `detail` distinguishes them,
 * and the operation preserves that text.
 */
const CASES: readonly Case[] = [
  { fixture: 'incident-delete-answers-no-content' },
  { fixture: 'incident-delete-refuses-a-missing-incident', code: 'INCIDENT_MISSING' },
  { fixture: 'incident-detail' },
  { fixture: 'incident-detail-refuses-a-non-positive-id', code: 'INVALID_INCIDENT' },
  { fixture: 'incident-detail-reports-a-missing-incident', code: 'INCIDENT_MISSING' },
  { fixture: 'incident-list-default-page' },
  { fixture: 'incident-list-for-a-period' },
  { fixture: 'incident-list-second-page-sorted-by-start-date' },
  { fixture: 'incident-list-sorted-by-name' },
  { fixture: 'incident-list-unknown-sort-field-is-refused', code: 'INVALID_PAGINATION' },
  { fixture: 'incident-log-a-new-incident' },
  { fixture: 'incident-log-accepts-an-incident-inside-working-hours' },
  { fixture: 'incident-log-accepts-a-window-that-touches-the-previous-one' },
  { fixture: 'incident-log-refuses-a-future-window-outside-the-period', code: 'INVALID_INCIDENT' },
  { fixture: 'incident-log-refuses-a-range-outside-the-period', code: 'INVALID_INCIDENT' },
  { fixture: 'incident-log-refuses-an-overlap', code: 'INCIDENT_OVERLAP' },
  {
    fixture: 'incident-log-refuses-a-window-that-starts-before-the-existing-one',
    code: 'INCIDENT_OVERLAP'
  },
  { fixture: 'incident-update-refuses-an-overlap', code: 'INCIDENT_OVERLAP' },
  { fixture: 'incident-update-writes-the-name-and-range' }
]

/**
 * The incident body normalized from the fixture to the contract response.
 *
 * Two normalizations from fixture data to operation responses:
 *
 * - a 204 has no body, and the envelope says the operation answered nothing (`z.void()`), so the
 *   fixture's `null` becomes `undefined`.
 * - an update fixture records `createdAt: null`. The column is not writable and
  *   the operation answers with the row as stored, which is what a screen can show, so the null is
 *   restored to the stamp the fixture's clock gives every incident it seeds. `onCallPeriods:update`
 *   has the same bridge already, untested by a fixture; `#501` is where a screen would feel it.
 */
function toAppForm(body: unknown): unknown {
  if (body === null) {
    return undefined
  }

  const incident = body as { readonly createdAt?: string | null }

  return incident.createdAt === null ? { ...incident, createdAt: FIXTURE_STAMP } : body
}

describe('the incident golden fixtures', () => {
  it('replays every incident fixture in the directory', () => {
    // A fixture nobody replays is not an oracle: adding one to `fixtures/golden/` has to add a line
    // here, and this is what says so.
    expect(CASES.map(({ fixture }) => fixture).sort()).toEqual(fixtureNames('incident-'))
  })

  for (const { fixture, code } of CASES) {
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
      // text, which is what makes the message shape comparable at all.
      expect(result.error).toEqual({
        code,
        message: (golden.expected.body as { detail: string }).detail
      })
    })
  }
})

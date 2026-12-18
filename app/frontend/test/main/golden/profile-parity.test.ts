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
    * The input the refusal names when the operation includes that detail. The fixture records only
    * `detail`, so there is no field to compare.
   */
  readonly field?: string
}

/**
 * Every profile fixture, one line each. The fixture stores a status and problem detail; the
 * operation returns the same message under an error code, and this table records that mapping.
 */
const CASES: readonly Case[] = [
  { fixture: 'profile-create-applies-the-defaults' },
  { fixture: 'profile-create-is-refused-when-one-exists', code: 'PROFILE_ALREADY_EXISTS' },
  { fixture: 'profile-delete-answers-no-content' },
  { fixture: 'profile-get-lists-working-days-in-calendar-order' },
  { fixture: 'profile-get-reports-a-missing-profile', code: 'PROFILE_MISSING' },
  { fixture: 'profile-update-accepts-a-window-that-advances-by-seconds' },
  { fixture: 'profile-update-applies-the-new-values' },
  { fixture: 'profile-update-clears-the-feed-url-when-it-is-blank' },
  { fixture: 'profile-update-keeps-the-feed-url-when-the-request-omits-it' },
  {
    fixture: 'profile-update-refuses-a-feed-url-outside-the-incident-io-host',
    code: 'INVALID_CALENDAR_FEED_URL',
    field: 'calendarFeedUrl'
  },
  {
    fixture: 'profile-update-refuses-a-feed-url-without-the-authority-form',
    code: 'INVALID_CALENDAR_FEED_URL',
    field: 'calendarFeedUrl'
  },
  {
    fixture: 'profile-update-refuses-a-rate-not-greater-than-one',
    code: 'INVALID_HOURLY_RATE',
    field: 'hourlyRate'
  },
  {
    fixture: 'profile-update-refuses-a-standby-percentage-below-the-floor',
    code: 'INVALID_STANDBY_PERCENTAGE',
    field: 'standbyWeekdaySundayHolidayPercentage'
  },
  {
    fixture: 'profile-update-refuses-an-empty-working-day-set',
    code: 'INVALID_PROFILE',
    field: 'workingDays'
  },
  {
    fixture: 'profile-update-refuses-a-work-window-that-does-not-advance',
    code: 'INVALID_PROFILE',
    field: 'workEndTime'
  }
]

interface GoldenProfileBody {
  readonly hourlyRate: number
  readonly standbyWeekdaySaturdayPercentage: number
  readonly standbyWeekdaySundayHolidayPercentage: number
}

/**
 * The profile body from the fixture, normalized to the text the operation returns.
 *
 * A profile fixture carries each decimal at its scale: the column's on a read (`12.50`), and the
 * request's own on a create or update (`15.5`, `0.071`). The contract returns every decimal at its
 * column's scale — `contract/values.ts`, decided in #488 — so the fixture's numbers
 * are restored to the scale the store keeps before the two are compared. The value is what the
 * fixture proves; the spelling differs deliberately, and this is the one place it is
 * bridged.
 */
function atStoredScale(body: unknown): unknown {
  const profile = body as GoldenProfileBody

  return {
    ...profile,
    hourlyRate: profile.hourlyRate.toFixed(2),
    standbyWeekdaySaturdayPercentage: profile.standbyWeekdaySaturdayPercentage.toFixed(5),
    standbyWeekdaySundayHolidayPercentage:
      profile.standbyWeekdaySundayHolidayPercentage.toFixed(5)
  }
}

describe('the profile golden fixtures', () => {
  it('replays every profile fixture in the directory', () => {
    // A fixture nobody replays is not an oracle: adding one to `fixtures/golden/` has to add a line
    // here, and this is what says so.
    expect(CASES.map(({ fixture }) => fixture).sort()).toEqual(fixtureNames('profile-'))
  })

  for (const { fixture, code, field } of CASES) {
    it(`reproduces ${fixture}`, async () => {
      const golden = readFixture(fixture)
      const result = await replayFixture(golden, FIXTURE_CLOCK)

      if (golden.expected.status < 400) {
        // A 204 has no body; the envelope says the operation answered nothing, as `z.void()` does.
        const data = golden.expected.body === null ? undefined : atStoredScale(golden.expected.body)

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

# Golden fixtures

The golden oracle for the app's compensation rules: every rule is captured here as input plus the
exact expected response, and the app replays the ones its operations cover
(`app/test/main/golden/`).

These values are frozen. They are the reference behaviour the app has to match; a fixture that no
longer matches is a bug in the app, not a file to update by hand.

A fixture records what the app does, not only what `doc/` says. The known disagreements between the
prose and the behaviour are listed at the end; the fixtures win there.

## What a fixture is

One file per case, self-contained: the state to seed, the request to make, and the response the
operation produces.

```json
{
  "description": "What rule this fixture protects, in one sentence.",
  "given": {
    "profile": { "workingDays": ["MONDAY"], "workStartTime": "09:00", "workEndTime": "17:00",
                 "hourlyRate": 10.00, "standbyWeekdaySaturdayPercentage": 0.06700,
                 "standbyWeekdaySundayHolidayPercentage": 0.08400 },
    "onCallPeriods": [
      { "startDateTime": "2025-12-01T14:00", "endDateTime": "2025-12-08T14:00",
        "holidays": [ { "date": "2025-12-02", "name": "Company day" } ],
        "incidents": [ { "name": "INC-1981 …", "startDateTime": "…", "endDateTime": "…" } ] }
    ]
  },
  "request": { "method": "GET", "path": "/api/v1/oncall-periods/1/report" },
  "expected": { "status": 200, "body": { } }
}
```

`request` is the fixture's replay key, not an HTTP call the app makes: the golden harness maps it to
the operation and payload a window would send.

- `given` is seeded through the operations in a fixed order — the profile (`profile:create`), then each
  period (`onCallPeriods:create`), its holidays (`onCallPeriods:replaceHolidays`) and its incidents
  (`incidents:log`). Incidents take their `onCallPeriodId` from the period they sit under, so ids are
  implied by position and are always 1, 2, 3… — the suite truncates the user tables and restarts
  their identities before every fixture. `"profile": null` says the fixture starts with no profile at
  all (a create, or the read's refusal); every other fixture states the profile it starts from, so
  none inherits the one before it.
- The compensation-rate table is reference data, not part of `given`: a rate fixture starts from the
  75 rows the migrations seed, and the suite restores them — rows and id sequence — after every
  fixture, because a rate fixture creates, edits and deletes rows in that table.
- `expected` is frozen, never edited by hand. Numbers keep a fixed scale (`15.0000`,
  `0.06700`), so an implementation that calculates with floats fails on `15.0` even though the values
  are equal, and the file's keys are sorted so regenerating an unchanged build rewrites the same
  bytes. For the profile's create and update, the scale in the file is the *request's* own (`15.5`,
  `0.071`); the app answers the column's scale, and
  `app/test/main/golden/profile-parity.test.ts` says where and why it restores it before comparing.
  The rate fixtures have the same bridge at `NUMERIC(10,4)`, plus a spelling one: a slot boundary is
  `'00:00:00'` in the fixture and `'00:00'` in the app, and `rates-parity.test.ts` records both.
  `overtime-parity.test.ts` has the same bridge for the hours and the allowance percentage, which the
  fixture wrote as JSON numbers and the app answers at scale 4; `report-parity.test.ts` restores the
  same three: the grouped hours and the allowance percentage at scale 4, and the standby hours it also
  carries.
- An incident update's fixture carries `createdAt: null`. The column is not updatable and the app
  answers the row as stored, so `app/test/main/golden/incident-parity.test.ts` bridges that null to
  the stored stamp, as it does for the profile's and the rate table's decimal scales.
- Fixtures are dated in a past week (December 2025) and the suite pins the clock, so nothing here
  depends on when the suite runs. The pinned instant is a whole minute, because the app keeps
  timestamps to the minute (`app/src/main/domain/clock.ts`) and the fixtures were written at that
  precision: a fixture whose `createdAt` carried seconds would disagree with the app for a reason that
  has nothing to do with the rule under test. The clock is pinned, so `createdAt` is the fixed
  instant rather than the moment the suite ran.

## Reference data a fixture relies on but does not contain

The overtime allowance table is seed data, not part of a fixture, and the earnings fixtures also use
two constants from the domain. All of it is small enough to state here, so a fixture can be recomputed
from this directory alone:

| Input | Value |
|---|---|
| `OVERTIME_ALLOWANCE`, `WEEKDAY` | 00:00–06:00 50%, 06:00–18:00 0%, 18:00–22:00 35%, 22:00–24:00 50% |
| `OVERTIME_ALLOWANCE`, `SATURDAY` | 00:00–22:00 50%, 22:00–24:00 75% |
| `OVERTIME_ALLOWANCE`, `SUNDAY_HOLIDAY` | 00:00–24:00 100% |
| `OVERTIME_BASE` | 100% |
| Standard monthly hours (standby earnings) | 160 |

The allowance is one row per hour, and an overtime block is split per row: a 21:00–23:30 Saturday
incident yields 50% for 21:00–22:00 and 75% for the two hours after, each rounded up on its own.

The two earnings arithmetic steps are worth stating, because the rounding order is what a fixture
proves: a standby line is `hours × hourlyRate × 160 × percentage ÷ 100` rounded once at scale 2, and
an incident line is the `100%` base hours plus every allowance row's hours, each of those entries
divided at scale 2 with `HALF_UP` before they are added into the subtotal.

The rate fixtures exercise this table through the rate operations and may write it; the suite restores
the seed — rows and id sequence — after every fixture, so a create, an edit or a delete cannot leak
into the next one.

## What is covered

| Fixture | Rule it protects |
|---|---|
| `standby-full-week-mon-to-fri` | 15-hour cap on a working day, 24 hours on a non-working day, Saturday and Sunday rates, the 7- and 9-hour partial first and last days |
| `standby-holiday-removes-the-15-hour-cap` | A holiday on a working day is 24 hours at the Sunday/Holiday rate, uncapped |
| `standby-holiday-on-the-handover-monday` | Holidays on the boundary Mondays split the week into 10 and 14 hours, both at the Sunday/Holiday rate |
| `standby-saturday-holiday-and-sunday` | A Saturday that is a holiday takes the Sunday/Holiday rate; Sunday keeps it |
| `standby-part-time-tuesday-to-saturday` | Profile whose working days are not Monday–Friday: Saturday is capped at 15 |
| `standby-weekend-shift-worker` | Non-working Monday–Friday are 24 hours, still on the Monday–Saturday rate; working weekend days keep the 15-hour cap |
| `standby-part-time-wednesday-off` | A single non-working weekday among working ones is a 24-hour day |
| `standby-single-day-period` | A period that starts and ends on one day is the elapsed hours |
| `overtime-weekday-before-working-hours` | Work outside 09:00–17:00 in the 50% weekday slot, one line per rate row |
| `overtime-saturday-two-allowance-slots` | One base and one allowance line per hourly rate row (50%, then 75%) |
| `overtime-rounds-up-to-whole-hours` | 1h15m rounds up to `2.0000` claimable hours, four decimals intact |
| `overtime-rounds-each-rate-row-up` | Rounding happens per rate row: 10 minutes either side of the hour is 2 hours, not 1 |
| `overtime-uses-the-profile-work-window` | Overtime is what falls outside the profile's own working hours, and a 0% row emits no allowance line |
| `overtime-crosses-midnight` | Split at midnight, and the rate follows the day the incident started — 50%, not the Sunday 100%, after midnight |
| `overtime-on-a-holiday` | A holiday makes an incident inside the working window a full Sunday/Holiday 100% block, not a 409 |
| `overtime-without-a-profile` | No profile falls back to the default 09:00–17:00 Monday–Friday week and still prices the incident |
| `overtime-during-working-hours-is-refused` | An incident entirely inside working hours is a 409 problem detail |
| `report-full-week-with-holiday-and-incidents` | Full report: standby lines, holidays, grouped overtime across 35%, 100% and midnight-crossing slots |
| `report-merges-overtime-lines-of-the-same-slot` | Two incidents in one slot merge into one line listing both ids |
| `report-empty-period` | A period with no incidents and no holidays is a report, not an error: no overtime lines, zero incidents, the standby lines of its dates |
| `earnings-standby-plus-overtime` | Money: standby priced with the 160-hour factor, incident base and allowance, grand total |
| `earnings-sunday-only-period` | A Sunday-only period: one Sunday/Holiday standby line, no incidents |
| `earnings-rounds-each-entry-before-summing` | Rounding happens per entry before the sum: a `10.01` rate answers `32.54` and `74.43`, where summing first and rounding once answers `32.53` and `74.42` |
| `period-list-default-page` | The default list page: `startDateTime DESC`, the id tie-breaker, and only the page's holidays attached |
| `period-list-second-page-sorted-by-end-date` | An explicit `sort=endDateTime,asc` on page 1, so the page offset and the direction both have to be read |
| `period-detail-with-holidays` | The detail body: holidays in date order, `createdAt`, and no incidents |
| `holiday-list-keeps-the-stored-set` | The holiday read: a bare array of date and name in date order, including the holiday that removes Tuesday's 15-hour cap |
| `holiday-replace-writes-the-new-set` | A replace drops the previous set, answers only the new one, and keeps the request's own order |
| `holiday-replace-clears-the-set` | An empty set is a value: it clears the period's holidays rather than changing nothing |
| `period-list-unknown-sort-field-is-refused` | A sort field outside the whitelist is a 400 whose `detail` names the allowed fields, not a default page |
| `period-create-overlap-is-refused` | An overlap of one hour is refused; the check is on the interval, not the dates |
| `period-create-shorter-than-an-hour-is-refused` | 59 minutes is refused while 60 is accepted, so the rule is the truncated hour count |
| `period-create-ending-before-it-starts-is-refused` | The ordering check answers before the length check, with its own message |
| `incident-list-default-page` | The incident list's default: every period's incidents, earliest start first, and a working-hours incident among them |
| `incident-list-for-a-period` | `onCallPeriodId` narrows both the page and its totals; an explicit `sort=startDateTime,desc` is applied |
| `incident-list-second-page-sorted-by-start-date` | The page offset is read from the request while the totals still describe all three incidents |
| `incident-list-sorted-by-name` | `sort=name`: the whitelist's text column, ordered upper case before lower |
| `incident-list-unknown-sort-field-is-refused` | The incident list's own sort whitelist, in the message that names it |
| `incident-detail` | The incident body's six fields, seconds and all, including the period it belongs to |
| `incident-detail-refuses-a-non-positive-id` | An id of `0` is a 400 naming the id rule, before any lookup |
| `incident-detail-reports-a-missing-incident` | Reading an id that is not there is a 404 naming it |
| `incident-log-a-new-incident` | A log answers 201 with the stored row, stamped by the injected clock |
| `incident-log-accepts-an-incident-inside-working-hours` | A window wholly inside 09:00–17:00 is a valid row; the calculation is what refuses it |
| `incident-log-accepts-a-window-that-touches-the-previous-one` | The overlap query is strict on both sides: an incident starting where the last one ended is accepted |
| `incident-log-refuses-an-overlap` | An incident starting inside an existing one is a 409 |
| `incident-log-refuses-a-window-that-starts-before-the-existing-one` | The mirror case: a start outside and an end inside is refused too, so the whole interval is compared |
| `incident-log-refuses-a-range-outside-the-period` | An end past the period's end is a 400 naming `endDateTime` |
| `incident-log-refuses-a-future-window-outside-the-period` | A window in the future is still bound by the on-call period: with no future rule, the period check refuses it |
| `incident-update-writes-the-name-and-range` | An update writes the name and both timestamps and keeps the period (its `createdAt` is the bridge above) |
| `incident-update-refuses-an-overlap` | Moving an incident onto another in the same period is a 409: the row under update is excluded, not the query |
| `incident-delete-answers-no-content` | Delete is a 204 with no body |
| `incident-delete-refuses-a-missing-incident` | A repeated incident delete is a 404 naming the id, not the period delete's quiet 204 |
| `profile-create-applies-the-defaults` | A create's defaults (1, 0.067, 0.084), the set of days collapsing a duplicate and answering in calendar order |
| `profile-create-is-refused-when-one-exists` | A second profile is a 409, after the field rules have passed |
| `profile-get-lists-working-days-in-calendar-order` | The read: calendar order, not the column's alphabetical order, and the stored scale |
| `profile-get-reports-a-missing-profile` | Reading with no row is a 404 with its message, not an empty body |
| `profile-update-applies-the-new-values` | An update writes every field, answers calendar order, and keeps the request's values |
| `profile-update-clears-the-feed-url-when-it-is-blank` | A blank feed URL is a value: it clears the stored one, where an omitted one keeps it |
| `profile-update-accepts-a-window-that-advances-by-seconds` | The work window is compared at LocalTime precision: advancing by 30 seconds is after |
| `profile-update-keeps-the-feed-url-when-the-request-omits-it` | An omitted value keeps the stored one; only a blank clears it |
| `profile-update-refuses-an-empty-working-day-set` | The day-set rule, first in the validator's order |
| `profile-update-refuses-a-work-window-that-does-not-advance` | `workEndTime` must be after `workStartTime` |
| `profile-update-refuses-a-rate-not-greater-than-one` | Exactly 1.00 is refused: the boundary the rule is strict about |
| `profile-update-refuses-a-standby-percentage-below-the-floor` | The 0.001 floor, and that its message names the field |
| `profile-update-refuses-a-feed-url-outside-the-incident-io-host` | The calendar-feed URL host rule |
| `profile-update-refuses-a-feed-url-without-the-authority-form` | `https:host/path` has no host to check, so it is not a valid URL |
| `profile-delete-answers-no-content` | Delete is a 204 with no body |
| `rates-list-default-page` | The rate table's default page: id order, the three base rates first, `totalElements` 75 and `totalPages` 4, percentages at `NUMERIC(10,4)` |
| `rates-list-last-page` | The offset: page 3 holds the last fifteen rows, and the totals still describe the table |
| `rates-list-sorted-by-percentage-desc` | `percentage` ordered as a number (`'75.0000'` must not outrank `'100.0000'`), with the query's own `id` order among equals |
| `rates-list-sorted-by-time-from` | The NULL placement: the three base rates come last in an ascending `time_from` sort |
| `rates-list-unknown-sort-field-is-refused` | A sort field outside the whitelist is a 400 naming the allowed fields |
| `rates-create-a-new-allowance-slot` | A create is always `OVERTIME_ALLOWANCE`, id 76 after the seed, and the request's own scale is echoed |
| `rates-create-refuses-a-duplicate-slot` | The duplicate lookup compares `LocalTime` values: `'18:00'` collides with the stored `'18:00:00'` |
| `rates-create-refuses-a-missing-day-type` | The validator's first rule and its message, before any lookup |
| `rates-update-writes-the-percentage-and-label` | An update writes only those two values; the slot, its day type and its category stay |
| `rates-update-refuses-a-missing-rate` | An update of an id that is not there is a 404 naming it |
| `rates-delete-answers-no-content` | Delete is a 204 with no body |
| `rates-delete-refuses-a-protected-rate` | Only `OVERTIME_ALLOWANCE` rows may be deleted; a base rate is a 409 naming it |

## Changing a fixture

A fixture's `expected` is frozen reference behaviour, not a snapshot of the current app. When a golden
test disagrees, the app is what changed; fix the app, not the file. Editing a value here silently
redefines correct behaviour, and nothing else checks it.

The one exception is a fixture whose rule is deliberately changed by a documented decision. That is a
review-visible change to this directory, and it needs the same scrutiny as the rule itself.

The suite seeds each fixture, calls the operation and compares `expected`. A mismatch fails with the
JSON path that differs:

```
standby-full-week-mon-to-fri no longer matches this fixture: A Monday 14:00 to Monday 14:00 week …
expected.body.entries[1].hours: golden value 15.0000 but the app produced 24.0000
```

## Known disagreements between `doc/` and the build

Captured as the app behaves; the app must match these, and neither is a reason to change the
fixtures:
- **Sunday as a working day.** `doc/on-call-compensation.md` says a Sunday is always a 24-hour
  Sunday/Holiday day. The build caps any day in the profile's `workingDays` at 15 hours even when it
  is a Sunday, so a weekend-only profile gets 15 capped hours on Sunday (see
  `standby-weekend-shift-worker`).
- **Overtime on a non-working day.** `doc/edge-cases.md` says time-for-time applies instead of
  overtime on a day off. The build pays overtime for any incident outside working hours, including on
  days that are not in the profile's `workingDays` (see `overtime-saturday-two-allowance-slots`,
  whose incident is on a Saturday).

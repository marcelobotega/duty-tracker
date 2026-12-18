# Duty Tracker desktop app

Duty Tracker is an Electron desktop app for managing on-call periods, incidents, compensation rates,
earnings and MyHR reports. A hardened window renders Vue over `app://`; the renderer reaches the
local SQLite store only through named, validated operations. The app also includes a first-run setup
wizard, a calendar-feed preview, a menu-bar extra and a signed self-updater.

## Commands

Run from `app/`.

```bash
pnpm install         # also fetches the Electron binary (~120 MB)
pnpm dev             # window over app://, HMR from the Vite dev server
pnpm verify          # the gate: lint → arch → build → typecheck → test:coverage → sonar:report
pnpm test:e2e        # Playwright against the packaged app; needs `pnpm package` first (macOS)
pnpm build           # out/{main,preload,renderer}
pnpm typecheck       # main + preload (tsc) and renderer (vue-tsc)
pnpm typecheck:node  # main + preload + contract + node tests
pnpm typecheck:renderer # renderer and renderer tests
pnpm lint            # eslint, including the "no Node in the renderer" rule
pnpm lint:fix        # apply ESLint fixes
pnpm arch            # dependency-cruiser layer rules
pnpm test            # all vitest projects (watch; add --run for one shot)
pnpm test:watch      # all vitest projects in watch mode
pnpm test:coverage   # all vitest projects with coverage
pnpm test:main       # node environment
pnpm test:renderer   # happy-dom
pnpm test:browser    # real Chromium via Playwright
pnpm preview         # preview the built app
pnpm updater:keygen  # writes a signing pair once; refuses to overwrite an existing one
pnpm updater:sign    # signs a release archive into latest.json (needs the private key)
pnpm sonar:report    # writes SonarCloud test execution report from coverage results
pnpm icons:tray      # redraws resources/tray/*.png
pnpm package         # electron-builder: dist/DutyTracker-<version>-arm64.zip (macOS, arm64)
pnpm package:dir     # the same bundle in dist/mac-arm64, without the zip
```

`pnpm verify` is the same sequence `app-ci.yml` runs, in the same order, so a green local run and a
green CI run mean the same thing. The build comes before the typecheck so a broken build fails in
seconds rather than after two `vue-tsc` programs; coverage produces the reports consumed by
`sonar:report`.

`pnpm package` runs only on macOS: it signs the bundle with `codesign`, which no other host has. The
configuration is `electron-builder.json` and the signing entitlements are
`build/entitlements.mac.plist`; the `package` script passes `--publish never` because the release
workflow publishes with `gh`, not with electron-builder's own publishers.

`pnpm test:e2e` is outside `pnpm verify` because it drives the packaged bundle: it needs macOS and a
`pnpm package` run first. It launches `dist/mac-arm64/Duty Tracker.app` on a throwaway user-data
directory and walks the first run — the wizard, the native period sheet, a period, an incident, the
earnings total and one step of the walk — so a bundle that cannot open, migrate or write is caught
before the release workflow publishes it. Set
`DUTY_TRACKER_E2E_APP` to drive another bundle; `e2e/` holds the spec and its fixtures.

To open the built bundle the way `pnpm dev` opens the dev one:

```bash
pnpm build && npx electron .
```

## Installing, updating and uninstalling

Install and launch the latest release in `~/Applications` with one command:

```bash
curl -fsSL https://github.com/marcelorodrigo/duty-tracker/releases/latest/download/install.sh | sh
```

`scripts/install.sh` is that script, and CI publishes it as a release asset. It reads `latest.json`
— the same manifest the updater reads — refuses anything but an arm64 macOS host, checks the
archive's size and SHA-256 before unpacking it with `ditto`, replaces an existing install instead of
nesting one, and launches the result. It needs no `sudo`, and it shows no Gatekeeper dialog: the app
is written to a folder the account owns, and a `curl` download carries no `com.apple.quarantine`
attribute, so there is nothing for Gatekeeper to assess. A `.zip` fetched in a browser is the other
path, and macOS quarantines that one, so its first launch goes through *Open Anyway*.

Options travel after `sh -s --` (a bare `| sh` discards them): `sh -s -- --help` prints usage and
exits, `sh -s -- --version 0.1.8` reads that tag's own `latest.json` instead of the latest release's —
the same size/SHA-256 checks, against the pinned release — and `sh -s -- --no-launch` installs without
opening the app. An unknown option or a malformed `--version` (anything but `MAJOR.MINOR.PATCH`, a
leading `v` aside) prints usage to stderr and exits 2 without downloading anything. Progress steps go
to stderr (color only on terminal streams, and `NO_COLOR`/`TERM=dumb` disable it outright), and the
result with the next steps goes to stdout. When an install already exists the installer names its
version (`Replacing Duty Tracker 0.1.8 with 0.1.9`) by reading the bundle's `Info.plist`, but still
reinstalls — re-running the command is the repair path when an update cannot replace the bundle,
pinned or not.

The installer checks the download against the manifest; unlike the updater it cannot verify the
manifest's ed25519 signature (that needs the compiled-in public key), so TLS to the release host is
what authenticates a first install. The installer is safe to re-run; that is also the fallback when
an update cannot replace the bundle (see *The self-updater* below). Updates are otherwise the app's
own job. `docs/releases/README.md` has the end-to-end check a release runs on a machine that never
had the app.

To uninstall, quit the app, delete it, and decide about the database:

```bash
rm -rf ~/Applications/Duty\ Tracker.app
rm -rf ~/Library/Application\ Support/Duty\ Tracker   # optional: this deletes the data
```

The app's data lives in `~/Library/Application Support/Duty Tracker/` (`productName`, so a packaged
build and a development build share it): `duty-tracker.db` is every period, incident and setting.
Deleting only the `.app` keeps the data for a reinstall later. For a manual backup, quit the app first
and copy the whole `~/Library/Application Support/Duty Tracker/` folder; in WAL mode the last writes
may remain in `duty-tracker.db-wal` until the app closes. Deleting the folder as well makes the next
launch a first run. **Settings → Data** resets the database to its seed and starts setup again.

## Verifying the app by hand

CI runs the tests, linters, architecture rules and build; this walkthrough checks the real window and
the data it displays. `pnpm test:e2e` after `pnpm package` launches the signed bundle on a throwaway
profile, finishes the wizard, opens and closes the period sheet through the native Popover API,
creates a period, logs an incident, asserts the earnings total and takes one step of the walk. The
recipe below covers screens the end-to-end test does not visit.

One caveat before you start: started from an agent's shell, the launch can stall before the app is
ready. Chromium initialises (the DevTools line appears) but `app.whenReady()` never runs: the main
thread blocks in `-[NSApplication _handleAEOpenEvent:]`, `/json/list` stays `[]`, and no
`duty-tracker.db` appears. Launch it from Terminal.app, or ask the user to launch while you drive the
debug port.

Build once to completion, then launch that bundle against a throwaway profile on a debug port:

```bash
pnpm build
TMP=$(mktemp -d)
npx electron . --user-data-dir="$TMP" --remote-debugging-port=9222 &
until curl -sf http://127.0.0.1:9222/json/list > /dev/null; do sleep 0.2; done   # wait for the page
curl -s http://127.0.0.1:9222/json/list   # url, title and webSocketDebuggerUrl of the page
```

`--user-data-dir` moves `app.getPath('userData')` with it, so `$TMP/duty-tracker.db` is the store this
launch created and your own profile is untouched. Three readers answer what a DoD asks: the bridge over
the debug port, the screen it renders, and the file through `node:sqlite`. Save each snippet as the
file named in its first comment, and run the `node` command under it.

```js
// page-check.mjs — the page: the IPC answer, and the screen that renders it
const [page] = await (await fetch('http://127.0.0.1:9222/json/list')).json()
const ws = new WebSocket(page.webSocketDebuggerUrl) // Node 26 ships a global WebSocket
await new Promise((open) => ws.addEventListener('open', open))

function evaluate(expression) {
  const id = Math.floor(Math.random() * 1e9)
  ws.send(
    JSON.stringify({
      id,
      method: 'Runtime.evaluate',
      params: { expression, awaitPromise: true, returnByValue: true }
    })
  )

  return new Promise((resolve) => {
    const onMessage = (event) => {
      const message = JSON.parse(event.data)
      if (message.id !== id) return
      ws.removeEventListener('message', onMessage)
      resolve(message.result.result.value)
    }

    ws.addEventListener('message', onMessage)
  })
}

console.log(JSON.stringify(await evaluate('window.api.profile.get()'))) // the IPC bridge
console.log(await evaluate('document.body.innerText')) // what the window actually shows
process.exit(0)
```

```bash
node page-check.mjs
```

```js
// store-check.mjs — the store: what the migrations wrote, read-only while the app holds it in WAL
import { DatabaseSync } from 'node:sqlite'

const db = new DatabaseSync(process.argv[2], { readOnly: true })
const rows = (sql) => JSON.stringify(db.prepare(sql).all())

console.log(rows('select rate_category, count(*) c from compensation_rate group by 1'))
console.log(
  rows(`select rate_category, percentage from compensation_rate
        where overtime_day_type is null order by rate_category`)
)
```

```bash
node store-check.mjs "$TMP/duty-tracker.db"
```

That launch created a new profile, so the first-run wizard comes before the shell: the second
`page-check` line shows `Welcome to Duty Tracker`, its two paths and the Skip button, and no header. Read
that wizard, then press **Skip for now** — or finish the fresh setup — and read the page again: the
`setup:complete` write it makes is what lets the shell render. On those two paths the window counts as
rendered when the second `page-check` line shows the `Duty Tracker` heading and the home screen's `No
  on-call period yet` empty state, which a throwaway profile has because it holds no history. A bridge that
answers into a blank window passes the first line and fails this one; the seed's values are checked on
the profile screen below.

The first `store-check` line counts what the seed wrote: one `ONCALL_WEEKDAY_SATURDAY`, one
`ONCALL_SUNDAY_HOLIDAY`, one `OVERTIME_BASE` and 72 `OVERTIME_ALLOWANCE` rows. A count cannot tell a
correct seed from 75 rows of the wrong percentages, so the second line reads the three base rates —
`0.0000`, `0.0000`, `100.0000` — the values `002-seed.sql` ships.

**Settings** (`#/settings`, which
redirects to `#/settings/profile`) is four panes whose navigation is the sidebar itself: while a pane
is open the source list gives way to `Back to app`, a `Settings` heading and the four rows, and the
pane's own name is the workspace's title. It edits the one profile — the working days, the work
window, the hourly rate, both standby percentages and the calendar-feed URL. The work window, both
standby percentages and the feed URL are still the seed's: `09:00`–`17:00`, `0.06700`, `0.08400` and
an empty
URL. The rate and working days depend on the setup: a launch whose wizard was skipped reads back
`1.00` and Monday–Friday, while a finished fresh setup reads back what you entered, such as `42.50`,
and the days you left pressed. **Allowance** lists the 72
slots the table holds, one row per slot and one column per day type. Edit a percentage, press Enter, and
the screen confirms with a toast and prices every cached calculation again; add a slot the table is
missing from the form under the table, where a slot that already exists is refused by name.

```js
await evaluate(`location.hash = '#/settings/profile'`)
await evaluate(`location.hash = '#/settings/allowance'`)
```

Open a period, then its **Earnings** segment (`#/oncall/<id>/earnings`) for the standby hours, the
incident subtotals and the grand total, or its **Report** segment (`#/oncall/<id>/report`) for the day
entries, the grouped overtime lines, the holidays the calculation priced and the walk **Enter in
MyHR** opens. A period has to exist first, and an incident wholly
inside 09:00–17:00 is absent from the earnings lines rather than priced at zero.

The calendar feed pane, `#/settings/feed`, pre-fills the profile's feed
URL, saves a new one and previews the events the app would propose, split into what is upcoming and
what happened in the past year. Pick an event and **Add incident** logs it against the current
period — in progress or scheduled — at the store's minute precision; the operation refuses a window
outside that period or one that overlaps, and its toast says so. All-day events and hourly, minutely and secondly recurrences are
absent because the parser drops them. The preview is the one operation that needs a network, and it
says which failure it met: a feed that refused the URL is not the same as one that could not be
fetched.

```js
await evaluate(`location.hash = '#/settings/feed'`)
```

Once every reader prints what is described above, stop the window this recipe launched and delete
its profile:

```bash
pkill -f -- "--user-data-dir=$TMP"   # only the window launched above carries that argument
rm -rf "$TMP"
```

A launch that renders is not the same claim as a launch that seeds: check each result independently.

## Layout

```
src/
├── contract/               # the shared language; imports neither Electron nor Node
│   ├── operations.ts       # one entry per operation: channel name + Zod input + Zod output
│   ├── names.ts            # the channel list the preload builds its bridge from
│   ├── values.ts           # the stored text formats every schema shares (decimal, time, date)
│   ├── pagination.ts       # the page/size/sort query every paginated operation takes
│   ├── profile.ts          # the engineer-profile schema and the day-of-week names
│   ├── on-call-period.ts   # the period, its holidays, one page of them, and the list query
│   ├── compensation-rate.ts # the rate table's schemas, its enums and the HH:mm slot boundary
│   ├── incident.ts         # the incident, one page of them, and the log/update/edit payloads
│   ├── earnings.ts         # day entries, standby lines, incident lines and the grand total
│   ├── report.ts           # the MyHR report: standby lines, holidays and grouped overtime lines
│   ├── calendar-feed.ts    # the preview: one event schema and the two lists it answers
│   ├── theme.ts            # the appearance preference: system | light | dark
│   ├── commands.ts         # the main→window commands: one channel, one Zod union
│   ├── bridge.ts           # the `window.api` type: the operations plus the command subscription
│   └── result.ts           # ErrorCode, the Result envelope, AppError
├── main/
│   ├── index.ts            # composition root: calls start()
│   ├── ipc/                # Electron-free: parse input, run the use case, parse output
│   │   ├── index.ts        # registerOperations: one listener per declared operation
│   │   └── handlers.ts     # the operations this build answers; use cases, plus the updater's restart
│   ├── usecase/            # the business operations; no store, no Electron
│   │   ├── pagination.ts   # page/size defaults, bounds and the sort whitelist
│   │   ├── profile/        # the four profile operations: create, get, update, delete
│   │   ├── on-call-period/ # the period's operations: create, get, list, update, delete,
│   │   │                   #   the holiday read and replace, the day entries and the
│   │   │                   #   earnings, then the report
│   │   ├── compensation-rate/ # the four rate operations: list, create, update, delete
│   │   ├── incident/       # the five incident operations: log, list, get, update, delete
│   │   ├── theme/          # the appearance preference's read and write
│   │   ├── calendar-feed/  # the preview: the profile's URL, fetched, parsed and split
│   ├── domain/             # the rules, with no I/O: money, clock, temporal values, errors
│   │   ├── money.ts        # Decimal helpers: stored decimals, HALF_UP 2/4/5, exactness assertion
│   │   ├── clock.ts        # the Clock port fixed to Europe/Amsterdam, system and fixed clocks
│   │   ├── local-date.ts   # LocalDate: 'YYYY-MM-DD', civil-day arithmetic, day of week
│   │   ├── local-time.ts   # LocalTime: 'HH:MM[:SS[.fff]]', toMinutes/toHours conversions
│   │   ├── local-date-time.ts  # LocalDateTime: the Amsterdam wall-clock text every column holds
│   │   ├── api-timestamp.ts   # timestamp text in the API: seconds when present
│   │   ├── working-days.ts    # the day set: alphabetical in the column, calendar order in a response
│   │   ├── engineer-profile.ts # the profile's validators, defaults and column scales
│   │   ├── calendar-feed-url.ts # the feed URL's rules: HTTPS, app.incident.io, no local host
│   │   ├── calendar-feed.ts    # the ICS parser: the window, the drops, the 1000-event cap
│   │   ├── on-call-period.ts  # the period's two rules: end after start, at least one hour
│   │   ├── holiday.ts        # a holiday inside the period, and no repeated date in one set
│   │   ├── incident.ts       # the incident's field rules, then its window inside the period
│   │   ├── compensation-rate.ts # the rate validators, the slot spellings and the column's scale
│   │   ├── standby-hours.ts    # raw hours per day, day entries, double-to-decimal conversion
│   │   ├── overtime.ts         # the overtime segments, their allowance slots and the midnight split
│   │   ├── grouped-overtime.ts # the MyHR grouping: one line per date, option and percentage
│   │   ├── overtime-hours.ts   # claimable hours per overtime segment
│   │   └── errors.ts       # one class per domain error, each with its ErrorCode
│   ├── gateway/            # the adapters that leave the process
│   │   ├── calendar-feed.ts # the ICS fetch: status codes, no redirect, 1 MB cap, 5 s connect / 10 s read
│   │   └── update.ts       # the release manifest and archive fetch, HTTPS only, size-capped
│   ├── updater/            # the self-update rules, with no Electron
│   │   ├── manifest.ts     # latest.json schema, the signed payload, the SHA-256 and size checks
│   │   ├── check.ts        # the check order: signature, version, size, checksum, then stage
│   │   ├── install.ts      # ditto unpack, bundle discovery, the detached replacement script
│   │   ├── public-key.ts   # the ed25519 trust anchor compiled into the binary
│   │   └── service.ts      # the UpdateService the menu, tray and IPC share
│   ├── platform/           # the only place Electron is imported
│   │   ├── app.ts          # single-instance lock, lifecycle, store + IPC + tray + menu wiring
│   │   ├── ipc.ts          # ipcMain.handle behind the registrar interface
│   │   ├── window.ts       # the window controller: create, show, toggle, send a command
│   │   ├── tray.ts         # the menu-bar icon: template image, GUID, clicks, refresh
│   │   ├── tray-menu.ts    # pure: the tray's rows, their enablement and the status line
│   │   ├── application-menu.ts             # installs the menu and the About panel
│   │   ├── application-menu-template.ts    # pure: the macOS menu structure
│   │   ├── updates.ts      # the signed check, staging, dialogs and the swap/relaunch
│   │   ├── security.ts     # window-open, will-navigate and webview guards
│   │   ├── protocol.ts     # app:// handler (dev proxy, production files, CSP header)
│   │   ├── protocol-rules.ts   # pure: path containment, CSP string
│   │   ├── navigation-policy.ts # pure: internal vs external URLs
│   │   └── permissions.ts  # denies every renderer permission request
│   └── store/              # the only place the SQLite driver is imported
│       ├── index.ts        # openStore({ file }): migrations, then the repositories
│       ├── database.ts     # the seam: prepare, run, all, get, exec, transaction
│       ├── sqlite.ts       # the one implementation, over node:sqlite
│       ├── migrations.ts   # user_version runner + the list of migrations
│       ├── backup.ts       # copies the .db (after a WAL checkpoint) before migrating
│       ├── migrations/     # 001-schema.sql, 002-seed.sql, 003-rate-label.sql, 004-setup.sql
│       ├── state.ts        # holdsOnlySeed and resetToSeed; internal state reads and writes
│       └── repositories/   # one per table in records.ts — profile, rates, periods, holidays,
│                           #   incidents — plus app_setting's setup and settings readers
├── preload/
│   ├── index.ts            # contextBridge: exactly the declared operations and one subscription
│   ├── bridge.ts           # builds the nested bridge; frozen, no generic invoke
│   └── commands.ts         # forwards app:command payloads; the renderer parses them
└── renderer/
    ├── index.html
    └── src/
        ├── main.ts             # createApp + Pinia + Pinia Colada + the router,
        │                       #   then the stored colour scheme onto <html>
        ├── color-scheme.ts     # the renderer's one theme reader; writes data-color-scheme
        ├── App.vue             # the shell: 44 px band, source list, update notice, <RouterView>
        ├── router.ts           # the screens over hash history; no debug routes remain
        ├── api/                # the typed client: api() over the preload bridge, call() unwraps
        ├── queries/            # defineQueryOptions / defineMutation per operation, and keys.ts
        ├── composables/        # thin use* wrappers: data/pending/error, never useQuery in a page;
        │                       #   useAppCommands turns a tray command into a route;
        │                       #   useUpdateReady turns an update-ready command into the floating notice
        ├── components/         # AppLogo, the period card, badge, delete modal and form,
        │                       #   the incident section, dialog, delete modal and
        │                       #   overtime summary, the capped-day badge both money
        │                       #   screens use, the profile form with the allowance
        │                       #   table and its cells, the source list and the update notice
        ├── pages/              # home, past, calendar-feed, oncall/new, oncall/:id, its
        │                       #   edit/earnings/report, settings/{profile,allowance,data},
        │                       #   and the 404
        ├── utils/              # mutationGuard, the allowance pivot rows and slot text,
        │                       #   dates/status, overtime, and the MyHR sheet the report
        │                       #   copies
        ├── types/              # Page<Item>
        └── assets/             # css
resources/tray/                # the menu-bar template icon and its @2x
build/icon.png                 # the 1024 bundle icon: the Dock, Finder and the About panel
build/entitlements.mac.plist   # the ad-hoc signature's disable-library-validation entitlement
electron-builder.json          # the macOS package: one arm64 zip, no dmg, no hardened runtime
scripts/install.sh             # the one-liner installer, published as a release asset
scripts/make-tray-icons.mjs    # `pnpm icons:tray`: draws those two PNGs from code
scripts/updater-keygen.mjs     # `pnpm updater:keygen`: the ed25519 pair, private half outside the tree
scripts/sign-manifest.mjs      # `pnpm updater:sign`: size, SHA-256 and signature into latest.json
```

## The domain core

`src/main/domain/` holds the rules and no I/O: it may not import the store, the platform layer or
Electron, and dependency-cruiser enforces that (`test/main/architecture.test.ts` proves the rule).

- **Money.** `decimal.js`, never a float. `roundMoney` rounds to two decimal places with `HALF_UP`,
  `roundHours` to four, and `exactlyAtScale` refuses to round at all: it throws instead
  of rounding when a value must already be exact at the requested scale. A stored `'0.06700'` is
  read at its own scale and emitted with `formatDecimal`, so `15` comes out `'15.0000'`, never
  `'15'`. Decimal value equality ignores spelling, so equivalent values such as `'15.5'` and
  `'15.50'` compare equal.
- **Standby-hour conversion.** `fromDouble(raw)` converts the result of the floating-point
  calculation through its decimal string before applying `HALF_UP` at scale 4. The standby-hours
  calculation preserves the order of its `+`, `-` and `Math.max` operations; a handover at 09:10
  rounds to `14.8333`.
- **The clock.** `Clock` answers `now()` (`LocalDateTime`, to the minute, which is the store's
  precision), `today()` and `nowInstant()`, always in `Europe/Amsterdam`; `fixedClock` freezes it in
  tests. The composition root injects it into the use cases that read time, which is why `createHandlers`
  takes the clock as an argument rather than defaulting it. Nothing else in `src/` may call `new Date()`
  or `Date.now()` — `eslint.config.mjs` fails the build on it, with `clock.ts` as the one exception.
- **Temporal values.** `LocalDate`, `LocalTime` and `LocalDateTime` are the stored strings with a
  parser and a formatter; they never become an instant. `addDays` and `daysBetween` walk the civil
  calendar with integer arithmetic, so the March day that lasts 23 real hours and the October day
  that lasts 25 are both whole compensation days. The sub-minute part of a timestamp
  (`…T15:36:37.527185`) is preserved rather than truncated.
- **Two forms of one timestamp.** The store keeps a minute (`'2025-12-15T14:00'`) and the operations
  answer timestamps with seconds (`'2025-12-15T14:00:00'`), because the golden fixtures compare that
  text. `domain/api-timestamp.ts` is the only place that formats API timestamps, and every operation
  that echoes a timestamp uses it.
- **The contract checks values, not just shapes.** `contract/values.ts` refuses `'2026-02-30T10:00'` and
  `'2025-12-01T25:00'` in the schema, so a form gets `VALIDATION_FAILED` with the field path instead of
  a `RangeError` the boundary can only answer as `INTERNAL`. The leap-year rule is restated there: the
  renderer compiles against `contract/` and must not pull `src/main/domain` into its program.
- **Errors.** `domain/errors.ts` has one class per domain error, each an `AppError` with its
  `ErrorCode`. The IPC registry carries each across the boundary as its own code instead of
  `INTERNAL`. A validation failure also carries the field it came from (`details`).
- **Working days are a set with two orders.** `domain/working-days.ts` reads the column's
  alphabetical CSV (`'FRIDAY,MONDAY,…'`) and answers in calendar order (`'MONDAY,…'`). A duplicate
  collapses on the way in, and the response's order never comes from the request's.
- **The profile's rules.** `domain/engineer-profile.ts` validates in this order —
  a non-empty day set, a work window that advances, a rate above 1, both standby percentages at
  least 0.001, an incident.io feed URL — then the use-case defaults (`1.00`, `0.06700`, `0.08400`)
  and the columns' scales. `domain/calendar-feed-url.ts` is `CalendarFeedUrlValidator`'s host and
  private-address rules, message for message.
- **The rate table's rules.** `domain/compensation-rate.ts` validates a day type, then both slot
  boundaries, compares `'18:00'` and `'18:00:00'` as one `LocalTime` slot, and supports the two
  spellings of a slot: `'HH:mm'` over the boundary, `'HH:MM:SS'` in the column. A percentage is
  written at `NUMERIC(10,4)` (`roundRatePercentage` in `money.ts`), one digit shorter than the
  profile's standby percentages, and refused once rounding would reach a million, which the column
  cannot hold.

### The profile's operations

The profile operations are `profile:create`, `get`, `update` and `delete`:

- **Create** takes a set of days in any order and a work window; the rate, both percentages and the
  feed URL are optional, and the defaults fill in what is missing. It refuses a second profile
  with `PROFILE_ALREADY_EXISTS`, after the field rules.
- **Update** writes the whole profile. A rate or percentage the request omits keeps the stored one,
  an absent `calendarFeedUrl` keeps the stored URL, while a blank one clears it. No profile is
  `PROFILE_MISSING`.
- **Delete** answers nothing and is not idempotent the way the period delete is: a store with no
  profile answers `PROFILE_MISSING`.
- **The response** has no `createdAt`: that column is the store's own history. The operation
  response and its golden fixture describe the profile fields only.

### The calculations

`onCallPeriods:calculate` returns day entries, `onCallPeriods:getEarnings` returns earnings and
`onCallPeriods:getReport` returns the report. The rules themselves are in `domain/`; the use cases read
the period, its holidays, the one profile, its incidents and the rate table, and write nothing.

- **Day entries.** One per date from the start date to the end date, inclusive. A boundary day is the
  part of the day outside the work window when it is a working day and the rest of the day when it is
  not; an interior day is 24 hours; a period inside one day is the elapsed hours. A working day in the
  middle is capped at 15 with `capped: true`. A stored holiday is not a working day, so it is 24
  uncapped hours; its label is `Holiday` and its rate type `SUNDAY_HOLIDAY`, as Sunday's always is.
  Every hour goes through the ordered floating-point expression first, then `fromDouble`, then
  `HALF_UP` at scale 4 — `standby-hours.test.ts` pins this calculation.
- **Earnings.** Each standby line is hours × hourly rate × 160 × the day's percentage ÷ 100, rounded
  at scale 2. Each incident line is its overtime entries priced at the base rate or their allowance
  percentage; an incident wholly inside working hours is absent, because the calculation refuses it
  rather than pricing zero. The grand total is the two sums added, rounded once more at scale 2. The
  `hoursSummary` text groups the allowance hours by percentage, highest first.
- **Overtime.** `domain/overtime.ts` calculates the
  segments outside the work window, the allowance slots inside each, the midnight split, and one
  claimable hour floor per sub-segment. The rate type follows the day the incident started. The
  `incidents:calculate` operation exposes those entries on their own, and `loadContext` reads the
  period only once. Like every period calculation it refuses a missing profile (`PROFILE_MISSING`,
  stated once by `requireProfile` in `incident/calculate.ts`) rather than pricing against an
  invented default week, and its answer carries the same `hoursSummary` sentence an earnings
  incident line carries — built once, in `incident/calculate.ts`, and printed by the window as-is.
- **Report.** `onCallPeriods:getReport` is the day entries, the period's holidays and the grouped
  overtime lines in one body: the standby half is `standbyEntriesFor` unchanged, the overtime half is
  every incident's segments tagged with its id. `domain/grouped-overtime.ts` is
  `GroupOvertimeLinesUseCase`: segments group by date, option and allowance percentage, the hours are
  summed as claimed (never re-rounded), each incident is named once per line, and the lines keep the
  order their keys first appeared in. An incident wholly inside working hours is absent, as it is
  from earnings; an empty period is a valid report with zero incidents and no overtime lines. The
  body has no grand total, so the report reconciles through its lines: the standby half equals
  `onCallPeriods:calculate` and the grouped hours equal the
  `incidents:calculate` claims, which `calculations.test.ts` asserts.

### The calendar feed

`calendarFeed:preview` is the one operation that leaves the machine: the main process fetches and
parses the ICS feed. The three layers are separate because each one has a failure of its own:

- **The gateway** (`main/gateway/calendar-feed.ts`) runs `CalendarFeedUrlValidator` again before the
  request, refuses a redirect rather than following one, answers `401`/`403`/`404` as
  `CALENDAR_FEED_AUTHENTICATION` and every other `4xx`/`5xx` as `CALENDAR_FEED_FETCH`, and caps the
  body at 1 MB both from `Content-Length` and as the bytes arrive. Requests have a 5-second deadline
  for connection, TLS and headers and a 10-second deadline for the full body. `fetch` is injected, so
  the suite proves the status mapping without a socket.
- **The parser** (`domain/calendar-feed.ts`): all-day events and
  `SECONDLY`/`MINUTELY`/`HOURLY` recurrences are dropped before expansion, every other recurrence is
  expanded over `now − 1 year … now + 10 years` (the bound `ical.js` does not take), the occurrences
  are capped at a thousand in feed order, and each time is the Europe/Amsterdam wall clock with its
  seconds — an instant when the ICS named a zone, the written wall clock when it floated. The window
  is compared on that wall clock. A `RECURRENCE-ID` override that shares the master's UID replaces
  its occurrence's start, end and summary; an override from another series is ignored.
- **The use case** (`usecase/calendar-feed/preview.ts`) reads the one profile, refuses a missing one
  or a missing URL with `CALENDAR_FEED_NOT_CONFIGURED` before any work, then answers two lists of at
  most a hundred: `upcoming` soonest-first from now on, `past` most-recent-first inside the last
  twelve months. An event starting exactly now is upcoming, and the comparison is on `LocalDateTime`
  values, not their text.

The parser tests use stored calendar files under `test/fixtures/calendar-feed/`: each `.ics` file is
an input that can be inspected alongside the expected behavior.

### The golden fixtures

`test/main/golden/` replays the fixtures in `../fixtures/golden/` through the real store, use cases,
schemas and envelope, and compares the answer field for field. The fixture directory is maintained
at the repository root, and `app-ci.yml` runs on `fixtures/**` because the tests read it.

What the replay proves is the boundary and, where a fixture reaches one, the calculation itself: the
list and detail responses, holiday reads and replacements, profile and rate-table operations, day
entries, earnings, overtime and reports, including timestamps, holiday order, decimals at their
column scales and refusal messages. A fixture whose request this replay does not route fails rather
than passing quietly, and a test asserts that every `period-*.json`,
`holiday-*.json`, `profile-*.json`, `rates-*.json`, `standby-*.json`, `earnings-*.json` and
`report-*.json` file is in its case table — a fixture nobody replays is not an oracle.

Each fixture seeds through the operations the app answers: the profile through `profile:create`, each
period through `onCallPeriods:create`, and each period's holidays through
`onCallPeriods:replaceHolidays`. Calculations therefore read the same stored holiday set that the
fixture setup exercises; `holiday-list-keeps-the-stored-set` covers a period whose holidays affect
earnings.

Money and percentages are exact decimal strings at their stored scales. Golden assertions compare
their numeric values where spelling is not part of the response contract, and assert the stored scale
where formatting is part of it. Hours are formatted at scale 4, money at scale 2, and rate
percentages at scale 4 or 5 according to their columns. Decimal value equality ignores spelling, so
equivalent values such as `'15.5'` and `'15.50'` represent the same amount.

## The IPC spine

The renderer has one route to the main process: a named operation. There is no `ipcRenderer` and no
`invoke(channel, payload)` in the window, so a channel the app did not declare cannot be reached at
all.

- **The contract.** One entry per operation in `src/contract/operations.ts`: the key is the channel
  name, the value is the Zod schema of its input and of its output. The preload nests the name, so
  `profile:get` is `window.api.profile.get()`. The directory imports neither Electron nor
  Node, because the renderer compiles against it; dependency-cruiser fails the build if that changes.
- **The registry.** `registerOperations` listens on exactly the declared channel names and, per
  call, parses the payload, runs the use case and parses the result. A channel that is not in the
  contract gets no listener; invoking one fails the way Electron fails, with `No handler registered`.
- **The envelope.** Every call answers `{ ok: true, data }` or
  `{ ok: false, error: { code, message, details? } }`. Nothing thrown crosses the boundary:
  Electron's IPC copies little more than an error's message, so a code cannot survive as a thrown
  field. `ErrorCode` is a closed union: one code per domain error (`errors.ts`), plus
  `VALIDATION_FAILED` for a payload Zod rejected and `INTERNAL` for a bug. A use case throws
  `AppError` to choose one, and anything else becomes `INTERNAL` with a fixed message — the real
  error, stack and all, stays in the main process's log.
- **Validation failures** carry `details: [{ field, message }]`, where `field` is the dotted path Zod
  reported (`''` for the payload as a whole), so a form can point at the input that failed.
- **The bridge.** `src/preload/bridge.ts` builds one method per entry in `operationNames`, then
  freezes the object. The list is written out separately so the preload does not ship Zod, and a test
  fails the moment it and `operations` disagree.
- **Operations.** The bridge exposes profile create/get/update/delete; period list/get/create/update/
  delete and holiday read/replace; day-entry, earnings and report calculations; rate list/create/
  update/delete; incident log/list/get/update/delete and overtime calculation; calendar-feed preview;
  clock read; first-run status/complete/reset; the appearance preference's read/write; and the one
  clipboard write the report's copy uses (`clipboard:writeText`).
  Profile days answer in calendar order whichever order the request used. Pagination takes `page`
  and `size` with documented defaults and bounds, and `sort` accepts `field`, `-field`,
  `field,asc|desc` or several sort keys joined with `;`. Sort fields are restricted by a whitelist;
  an unsupported field answers `INVALID_PAGINATION`. The period list appends `id ASC` as a
  tie-breaker, while the rate and incident lists do not. Deletes that return no data do so explicitly;
  period updates and their holiday pruning run in one transaction, so a failed update leaves both
  unchanged.
- **The holidays.** `onCallPeriods:getHolidays` answers the stored set in date order;
  `replaceHolidays` replaces it whole, in one transaction (`store.holidays.replaceForPeriod`), so a
  failed write leaves the previous set intact, and answers the submitted set in the request's own
  order. An empty array is a value: it clears the holidays. Refusals carry the offending row's path
  so a form can mark it: a date
  outside the period is `HOLIDAY_DATE_OUT_OF_PERIOD` with `holidays.<n>.date`, and a repeated date is
  `HOLIDAY_ALREADY_REGISTERED` at the row that repeats the date. The period's dates are inclusive at both ends, as the
  prune on `update` is.
- **The incidents.** `incidents:log` validates in this order — name and window first, then the
  period, then the window inside it, then the overlap — so a request that is wrong twice answers the
  field rule, and a missing period is `INVALID_INCIDENT` with the message `Period not found`. A
  window wholly inside working hours is accepted: the row is valid, and
  `INCIDENT_DURING_WORKING_HOURS` is the overtime calculation's refusal,
  which is why `overtime-during-working-hours-is-refused` and
  `incident-log-accepts-an-incident-inside-working-hours` are the two halves of one rule. The overlap
  query is strict on both sides, so incidents that share a boundary do not collide, and `update`
  excludes the row it is writing — an incident may keep its own range while it is renamed. A repeated
  delete answers `INCIDENT_MISSING`. The `log` and `update` responses are the stored row.
- **The rate table.** `compensationRates:create` creates an `OVERTIME_ALLOWANCE` slot; the duplicate
  lookup compares times as values, so `'18:00'` collides with
  the stored `'18:00:00'`, and the table's unique index is the same rule as a backstop rather than an
  `INTERNAL`. `update` writes the label and the percentage only, and `delete` refuses the three base
  rates with `PROTECTED_COMPENSATION_RATE`. A delete of an id that is not there answers
  `COMPENSATION_RATE_MISSING`. A slot travels as `'HH:mm'` over the boundary and sits in the column as
  `'HH:MM:SS'`; the percentage leaves at `NUMERIC(10,4)`.

- **The clock.** `clock:now` answers the business wall clock to the minute, `'YYYY-MM-DDTHH:MM'`
  — the stored form — through the injected `Clock`. It is a channel of its own because the renderer
  may not read the clock (see *The domain core*): the home, past and detail screens ask what "now" is
  to label a period scheduled, active or past, and the answer compares as text. `useNow` re-reads it
  once a minute while a screen is open (`CLOCK_REFRESH_INTERVAL_MS`), so a screen left open across a
  handover relabels its periods, and it exposes the read's error and a retry, because a screen that
  cannot read the clock can label nothing.
- **The appearance preference.** `theme:get` answers the stored `system` | `light` | `dark`
  preference and `theme:set` writes it as `TEXT`; the same handler sets `nativeTheme.themeSource` in
  the same turn, so the native chrome follows a write without a relaunch. Startup reads the store
  inside `whenReady()` before the first `BrowserWindow` exists, and the window's `backgroundColor`
  comes from `nativeTheme.shouldUseDarkColors` rather than a fixed white; `nativeTheme`'s `updated`
  event repaints an open window. The renderer only writes `<html data-color-scheme>` from the read
  and computes nothing. The two canvas hexes live in `src/main/platform/window-canvas.ts`, and a test
  reads `tokens.css` so they cannot drift from `--canvas`.
- **The first run.** `setup:status`, `setup:complete` and `setup:reset` are the wizard's three:
  the status says whether the shell should show the wizard, the write records the minute it was finished
  or skipped, and the reset puts the store back to its seed. The status is the store's answer rather than
  a remembered flag, and it is two things at once: the record (`setup_completed_at`) and whether the
  store has moved past its seed (`!state.holdsOnlySeed()`). Either one means setup is complete, so a
  store with periods and no setup record is not asked to set itself up again, and a reset (which
  clears both) makes the wizard due. All three take
  no input: the one thing a caller could say, "skip", is the same write as finishing, because the
  migrations' seed is already a working default.

Adding an operation is therefore: schemas in `operations`, the name in `operationNames`, a handler in
`handlers.ts`, and — when it needs one — a use case under `src/main/usecase/`.

## The store

SQLite, one file, opened through `openStore({ file })`. The caller chooses the path —
`platform/app.ts` passes `app.getPath('userData')/duty-tracker.db` — and the store decides what is in
it. If the file cannot be opened or upgraded, the app says so in a native dialog and quits, rather
than running with no window and no message: a corrupt store is fatal, and repairing one is not what
the first-run flow does.

- **The seam.** `Database` has `prepare`, `run`, `all`, `get`, `exec` and `transaction`. `sqlite.ts`
  is the only module in the app that imports `node:sqlite`, and dependency-cruiser enforces it, so
  swapping the driver is one file.
- **Pragmas.** `journal_mode = WAL` and `foreign_keys = ON` are set on the connection as it opens.
  Foreign keys are off by default in SQLite, and a cascade that is not enforced silently leaves
  orphaned holidays and incidents behind when a period is deleted.
- **Every value as `TEXT`.** Money and percentages keep their stored scale (`'0.06700'`), times are
  `'HH:MM:SS'`, dates `'YYYY-MM-DD'`, timestamps Europe/Amsterdam wall-clock `'YYYY-MM-DDTHH:MM'`.
  There is no `REAL` column and no `created_at DEFAULT`: SQLite's `now()` is UTC, so the caller
  writes the business clock's value instead. The seed writes the epoch, because a seeded row is not
  a user action and a UTC "now" would be a wrong instant rather than an honest placeholder.
- **Migrations.** `001-schema.sql` defines the tables and indexes; `002-seed.sql` inserts the default
  profile and compensation rates; `003-rate-label.sql` ensures the Monday–Saturday rate label uses
  an en dash; and `004-setup.sql` adds the setup record. The runner applies everything above the
  file's `PRAGMA user_version` in a single transaction and bumps the version inside it, so an
  upgrade lands whole or not at all. The file is copied to
  `<file>.v<version>.bak` first, after a `wal_checkpoint(TRUNCATE)`: without the checkpoint the copy
  can miss committed pages that are still in the WAL, so a checkpoint that reports `busy` (a reader
  holds an older snapshot) aborts the upgrade instead of writing a stale copy. A file from a newer
  build is refused rather than opened.
- **The unique index.** SQLite compares NULLs as different values, so the index folds them to `''` —
  `COALESCE(overtime_day_type, ''), COALESCE(time_from, ''),
  COALESCE(time_to, '')` — which keeps the three base rates unique against a second copy of
  themselves.
- **Setup and settings bookkeeping.** `004-setup.sql` adds the `app_setting` (`key`, `value`)
  table so the first-run wizard can record that it ran. The setup record belongs beside the data it
  describes. `store.setup` reads and rewrites `setup_completed_at`, and `store.settings` reads and
  rewrites `theme_preference` (defaulting to `system` when the key is absent). `store.state.resetToSeed()` is the one call
  that puts both back: in one transaction it
  empties *every* table the schema holds — read from `sqlite_master`, so a table a later migration adds is
  cleared without being listed — and writes the seed's five back. That is exactly what a fresh install
  holds, which is why the wizard is due again after a reset and the appearance preference returns to
  `system`.
- **Rows stay strings.** `records.ts` describes what a table hands back; turning `'0.06700'` into
  money or `'2026-04-27T09:00'` into a wall-clock value is the domain's job (`domain/money.ts`,
  `domain/local-date-time.ts`), so a repository never makes that decision on its own.

## Loading the renderer over `app://`

`file://` has an opaque origin, so it cannot be a CSP `'self'` and every asset request looks foreign.
The app therefore registers `app` as a privileged, standard, secure scheme and handles it:

- production: `appPathFor()` maps the request path into `out/renderer` and refuses anything that
  resolves outside it (`/../../etc/passwd`, percent-encoded or not);
- development: the same handler proxies to the Vite dev server, so the window origin is
  `app://bundle` in both modes and the CSP does not change shape between them;
- the CSP is a response header set by the handler. Development adds the HMR socket to
  `connect-src`; nothing adds `'unsafe-eval'`.

Routing is hash-based (`createWebHashHistory`): under `app://` there is no server-side fallback, so
`/periods` would be a request for a file that does not exist.

The dev server port is pinned to 5173 with `strictPort`. The page origin is `app://bundle`, so Vite's
HMR client cannot infer the dev server from `location`; both sides have to be told the address.

Tailwind compiles through its own Vite plugin: `tailwindcss()` in `electron.vite.config.mts` and
`vitest.config.mts` turns the `@import "tailwindcss"` in `main.css` into the renderer stylesheet,
and the layer order it lands in is `main.css`'s own header (`docs/design/tokens.md`).

## The menu-bar extra and the application menu

The tray is why this is a desktop app and not a browser tab. It lives entirely in
`src/main/platform/`: `tray-menu.ts` builds the rows as data, `tray.ts` owns the `Tray` and
`application-menu.ts` owns the menu bar. The window's side is one contract channel.

- **The icon.** `resources/tray/dutyTemplate.png` and its `@2x`: an alpha-only clock face, so macOS
  paints it black on a light menu bar and white on a dark one. Both files are drawn by
  `pnpm icons:tray` (`scripts/make-tray-icons.mjs`), which is a plain Node script with its own PNG
  encoder — the assets are reviewable source, not opaque binaries. Rename one, and
  `test/main/platform/tray-assets.test.ts` reads it back.
- **The position.** `new Tray(icon, TRAY_ID)` passes a fixed GUID. Electron hands that to the status
  item's `autosaveName`, which is what makes macOS remember where the user dragged the icon; a
  generated identifier would drop it back in the middle of the menu bar on every launch.
- **The clicks.** On macOS the tray does not use `setContextMenu` — that would turn the left click
  into a menu and take the toggle away. Left-click hides a visible window and brings a hidden one
  forward; a new window is shown on `ready-to-show`, and a click that hides it before then cancels
  that show. Right-click pops the menu, built on the spot from the store. On Windows and Linux,
  where the OS opens the menu itself, the menu is installed and refreshed instead.
- **The status.** `currentOnCall` (a use case, not the platform) picks the period the clock is inside,
  else the next handover, with the same half-open range the domain's overlap rule uses. The first row
  says `On call until 12 Jan 14:00`, `On call from 05 Jan 14:00` or `No on-call period`; it is
  recomputed every minute and whenever the window gains focus. "Log incident" is enabled whenever a
  period exists, in progress or scheduled, because an incident may sit anywhere inside its period,
  the future included.
- **The commands.** The tray cannot navigate the window, so main sends `app:command` — a declared,
  Zod-validated discriminated union in `src/contract/commands.ts`, with its channel constant in the
  zod-free `names.ts` so the preload can import the channel without loading a validator — and the
  window subscribes through `window.api.commands.on`. The route stays in the renderer, which is the only side that knows the
  router: `log-incident` opens `/oncall/:id?incident=new`, the detail screen opens its dialog and
  clears the query; `open-report` opens `/oncall/:id/report`. A malformed command is ignored.
- **The menu bar.** The application menu uses the macOS shape (app, Edit, View, Window, Help) with
  About naming `app.getVersion()` through the native About panel, Check for Updates beside it, and
  Reload/Developer Tools only in an unpackaged build. `pnpm dev` shows them; a packaged build does
  not. Help carries the app's GitHub link from `src/contract/links.ts`.
  About stays the version-only native panel: a menu item can be clicked and the panel's credits
  cannot, so the links live beside it rather than inside it.
- **Closing is not quitting.** While a tray exists, `window-all-closed` leaves the app running and
  the tray brings the window back — creating it again if it was closed. A platform whose status bar
  refused the icon still starts, and then closing the last window quits as it always did.
- **Updates.** Check for Updates calls the same `UpdateService` the launch timer does, and the tray
  keeps its row. The updater itself is the section below.

## The self-updater

The app updates itself without an Apple Developer ID. It checks
`releases/latest/download/latest.json` on GitHub, verifies what it downloaded, and replaces its own
`.app` as one unit.

- **The manifest is signed, not trusted.** `latest.json` carries `version`, `url`, `size`, `sha256`
  and an ed25519 `signature` over `JSON.stringify([version, url, size, sha256])`. The public key is
  compiled in (`updater/public-key.ts`); the private key is not in the repository and reaches the
  release script through `DUTY_TRACKER_SIGNING_KEY` (or `--key`). `scripts/sign-manifest.mjs` writes
  the file, and `test/main/updater/release-script.test.ts` runs the script and verifies its output
  with the app's own verifier, so the two payload definitions cannot drift.
- **Nothing unverified touches the disk as an app.** `updater/check.ts` fixes the order: parse the
  manifest, verify its signature, refuse an older version, then download. The archive's size and
  SHA-256 are checked before `ditto` sees it. A failure returns an outcome and only `ready` names a
  staged bundle; the platform reports a discard and the staged directory is never installed.
- **`ditto -x -k`, not `unzip`.** Plain `unzip` loses the symlinks and extended attributes a bundle
  carries, which breaks the ad-hoc code signature. `updater/install.ts` writes the archive, unpacks
  it with `ditto`, and requires exactly one `.app`. The archive and the unpacked bundle wait in the
  pending cache (`~/Library/Caches/com.marcelorodrigo.dutytracker/updater/pending/`): caches are
  the directory for content the app can regenerate, so the system may purge a staged update — the
  recovery is simply downloading it again, never installing half of one. The signed manifest sits
  beside them as `pending.json`, written only once unpacking succeeded.
- **The swap happens after the app quits.** A running process cannot reliably replace the bundle it
  is executing from, so `restart` writes a small detached shell script that waits for the pid to
  disappear, moves the old bundle to `.updating`, moves the staged one into place, restores the old
  one if that fails, and relaunches with `open`.
- **The swap runs after the app quits.** A detached script waits for the process to exit, moves the
  installed bundle aside, puts the staged bundle in place, restores the installed bundle if that
  fails (and clears the pending cache either way, so a failed swap is not retried on every next
  quit), then relaunches the app. The database is not changed by the update.
- **A read-only install disables the updater with an explanation.** `updateEligibility` refuses a
  development build, a platform the updater does not handle yet, and a bundle in a folder the
  account cannot write to — and the last one names the folder and says to move the app to
  `~/Applications`, rather than failing silently.
- **Checks run on launch and every 4 hours.** A background check stays silent unless it stages an
  update; then main sends `update-ready` and the window shows a toast at the top right —
  `Updated to v1.2.0` / `Restart to apply — or quit while automatic updates are on, and it installs
  then and there.` — with
  `Dismiss` and `Restart`. The restart dialog's default and cancel button is *Later*, so a stray
  Return or Escape never quits an app with a half-filled form. Checking from the menu while an
  update is staged offers the restart without downloading again.
- **Quitting installs a staged update; dismissing only hides the notice.** A staged bundle is not
  thrown away at quit: `will-quit` hands it to the same detached swap script a manual restart
  uses, and the next launch is the new version. `Dismiss` is recorded in main for that version
  this launch (`update:dismiss`), so no window created later in the session replays the toast —
  and nothing about the install changes. Settings → Data's *Update automatically* switch turns
  the whole mechanism off (no checks, no downloads, no install on quit) while an explicit restart
  into an already-staged build keeps working.
- **A pending update is revalidated before it is trusted.** On the next launch the staged bundle
  is restored only if its manifest still parses and verifies, its version is ahead of the running
  build, and the kept archive still matches the manifest's size and checksum — and even then the
  bundle is rebuilt from that archive, because the checksum vouches for the archive, not for
  files a half-emptied cache may have left unpacked. Anything less discards the pending cache
  wholesale; discarding itself never throws, so an unusable cache cannot block startup. The launch check then fetches the published manifest: the
  same version keeps the pending update without re-downloading, a newer one supersedes it, and an
  unreachable feed keeps the locally verified one for the next launch to recheck.
- **The key pair.** `pnpm updater:keygen` writes `.secrets/updater-signing-key.pem` (git-ignored) and
  `src/main/updater/public-key.ts`. Store the private half as the `DUTY_TRACKER_SIGNING_KEY` secret;
  losing it means the next release needs a new trust anchor. It refuses to overwrite either half, so
  rotating the key is deliberate: remove the old pair first, or pass new `--private`/`--public`
  paths.

## The renderer

The renderer is a Vue application with hash-based routing, Pinia state and the `App*` wrapper layer:

- **The routes, hash history.** `router.ts` lists the screens — home, the past
  list, `oncall/new`, `oncall/:id` with its `edit`, `earnings` and `report` children, the settings
  panes with their index redirect, the calendar-feed preview and reset screen, and the 404 catch-all.
  `test/renderer/Router.test.ts` visits every screen, follows `/settings` to
  `/settings/profile` and lands the unknown path on the catch-all. The first-run wizard is not one of
  them: it is a gate, not a screen (see *The first run* below).
- **The shell.** `App.vue` is `SetupGate` → a grid of the empty title-bar band, the source list and
  one workspace around `<RouterView>`. The band is `--titlebar-height`, the same number main passes
  to `titleBarOverlay.height` (`src/contract/window.ts`, `docs/design/shell.md`), and it holds no
  control: a drag region swallows clicks. The source list is the three stateless destinations from
  `destinations.ts` — `Current`, `Periods`, `Settings` — and its footer holds, in both sidebar modes
  and the 64 px rail, one chrome control opening the four panes upward (#677): `ShellFooterMenu` reads
  `SETTINGS_PANES` too, marks the current pane and navigates by route name, so the footer is a
  shortcut into Settings rather than a second navigation. The one app-level notice, a staged update,
  floats instead at the window's top right below the title-bar band: the source-list column is too
  narrow for its glyph, the version and its two actions together, and the Restart button clipped at
  the column's edge. Settings is the one destination that
  navigates in that column (#676): while a pane is open `SettingsSourceList` replaces the lockup and
  the source list with `Back to app`, the nav's name and the four rows of `SETTINGS_PANES`, the same
  list the layout reads for its `h1`. Back returns to the destination the window was on before
  Settings took the sidebar, and to `Current` when the pane was its first address. The update
  subscription lives above the gate, so an update staged while the wizard is up is not lost. The
  theme is main's; the renderer never computes one, and `AppLogo` draws the mark as one inline SVG
  in `currentColor`.
- **The typed client.** `api()` returns `window.api`, typed by the shared contract;
  there is no `$fetch`, no `useRuntimeConfig` and no second bridge. `call()` is the one place the
  result envelope is unwrapped: `ok: true` becomes data, `ok: false` becomes an `ApiError` carrying
  the code, the message and its `details`. `fieldErrors()` keys those details by the dotted field a
  form marked, and `rethrowFieldFailure()` is the rule that a failure naming a field — the contract's
  `VALIDATION_FAILED` or a domain refusal with `details` — belongs to the form while every other
  refusal was already toasted.
- **The query layer.** `queries/` holds the `defineQueryOptions`/`defineMutation` definitions for
  the cached reads and every write, plus the paged fetchers a list composable needs, keyed by
  `queries/keys.ts`; `composables/` wraps them with `data`/`pending`/`error` so a component never
  calls `useQuery` or `useMutation`. A query is one call: `call(() => api().profile.get())`. Pinia
  Colada owns caching and invalidation; the optimistic writes and the generation guard live in
  `utils/mutationGuard.ts` (`reconcileWrite` refuses to let a stale write overwrite a newer one), and
  the data flow is queries, composables, then components.
- **The period screens.** `useOnCallPeriods` pages the list through `useInfiniteList` and
  splits it with `clock:now` into the period in progress (or the next handover), the scheduled ones
  and the ended ones; the past screen re-asks from page 0 when its order changes and keeps loading
  while no ended period has turned up, but only once the clock has answered, because nothing can be
  classified as ended before it does. `useOnCallPeriodForm` owns the create and edit form's range,
  holiday rows and inline complaints: a failure that names a field (`startDateTime`, or a holiday's
  `holidays.<n>.date`) is shown on that input or row, and `reportFailure` stays quiet for it; every
  other refusal is a toast. The holidays are replaced whole, as the operation is, and a created
  period's id is remembered so a rejected holiday set is retried against that period rather than
  creating a second one. A save that does not move the displayed minute range sends no range update
  at all, so a stored row's sub-minute part survives an edit that only changed its holidays. The two
  range fields are the `AppDateTimeField` wrapper: a day control and a minute control, joined into
  the stored wall-clock text, in `dd/mm/yyyy` and on a 24-hour clock. `utils/dates.ts` formats that
  text without building a `Date`.
- **The incident screens.** `IncidentSection.vue` is the period detail's incident list: it
  pages through `useInfiniteList` like the past list, keeps the log/edit dialog and the delete
  confirmation, and prints each row's overtime from `incidents:calculate` (`useIncidentOvertime`):
  the summary sentence the operation carries (`hoursSummary`), with `utils/overtime.ts` wording only
  the wholly-inside-working-hours refusal. `useIncidentForm` is the dialog's
  state and rules — a name, both ends, the end after the start, and the window inside the period —
  following the domain's validator order, so a mistake is marked on the input rather than toasted
  after the dialog accepted it. Both dialog modes (log and edit) share that one composable, and there
  is no future rule: a window anywhere inside the period is valid. An incident wholly inside working
  hours is a valid row the calculation refuses, and its row says why instead of showing a figure.
- **The money screens.** `PeriodEarningsSegment.vue` prints `onCallPeriods:getEarnings` as it
  answers it — each standby line's hours at scale 4 and amount at scale 2, each incident's overtime
  summary and subtotal, and the grand total — and adds no figure of its own.
  `PeriodReportSegment.vue` prints
  `onCallPeriods:getReport`: the day entries under one heading per **rate type** (the option MyHR
  prices the day with, `WEEKDAY_SATURDAY` → *Monday-Saturday*, `SUNDAY_HOLIDAY` → *Sunday/Holiday*),
  the grouped overtime lines with the incidents each summed, and the holidays the calculation used.
  A day the 15-hour cap shortened carries `CappedDayMark` — *Capped at 15h* in the warning colour —
  because its hours would otherwise read as a short day rather than a clipped one. The headings and
  options come from `utils/myhr.ts`: the standby options are in the form's own spelling
  (`Monday-Saturday`, `Sunday/Holiday`) because that is a cell a reader matches against a dropdown,
  and an allowance line keeps the screen's `50% allowance`, because MyHR offers two option names for
  a bracket and the report does not know which one a reader's form shows. The action slot holds
  `Copy for MyHR`, which serializes the answer as JSON and writes it through `clipboard:writeText`
  (the renderer's `navigator.clipboard` is denied with every other permission), and `Enter in MyHR`,
  which opens the report's walk. Fixed column widths are dimensioned where they
  are declared, in each segment's `STANDBY_COLUMNS`: a fixed column is its longest printable
  line — a two-digit day's date (`25 May 2026`), `Wednesday`, the hours figure with its
  `Capped at 15h` badge before it on one line, and the amount figure — plus the cell's 12 px
  padding on each side,
  because `AppDataDisplay` lays out fixed and truncates what does not fit rather than widening.
- **The settings screens.** `ProfileForm` edits the one profile and `useProfileForm` holds its
  state: the days as toggles, the window as two `type="time"` inputs, the three decimals as text so
  they stay exact, and the feed URL as typed. The rules that need a value — the window advancing, the
  rate above one, the standby floor, the `https://app.incident.io/` host — are the operation's, and
  its `details` land on the input they name; the form adds only what cannot leave the window (a
  missing time, a value that is not a number, no working day) and the confirmation a rate above 200
  asks for. A window whose minute the form did not move is sent as the stored text, so a `09:00:05`
  value survives opening and saving the screen. `AllowanceTable` pivots the 72 rows into 24 slots
  by three day types — a slot with only some of its day types stays a row, and its empty cell offers
  the add form — and `AllowanceCell` is an explicit `idle`/`editing`/`saving` machine, so blur and a
  key arriving together cannot cancel or double-trigger a save. The add form is the create: the
  screen's one path to the table's unique index, whose
  duplicate names the day type and the slot rather than a field, so it is printed under the form.
  Either write reconciles its `QUERY_KEYS` entry and invalidates `earnings`, `onCallPeriodReport` and
  `incidents` — a percentage prices the hours those screens show — and a profile save invalidates the
  calendar feed's preview too, because the preview reads the profile's URL.
- **The calendar feed.** `SettingsFeedPage` is the URL field and the two event lists, with
  `useCalendarFeed` holding the preview query and the one write. The URL is the profile's own field,
  so saving it sends `profile:update` with that field alone; the save's `details` land under the
  input, and a landed save flips the query's `enabled` so the preview runs — entering a URL is the
  whole preview action. The screen's states are distinct on purpose: reading, empty, authentication
  refused, fetch failed, parse failed and not configured each say what happened
  (`utils/calendarFeed.ts` maps the codes), because the four a person can fix need different actions.
  **Add incident** sends `incidents:log` with the summary as the name and both ends cut to the
  store's minute; the operation still decides whether the window fits the current period, and a
  refusal is the mutation's toast. The action is offered whenever a current period exists, in
  progress or scheduled, for past and upcoming events alike; only the absence of a current period
  is called out.
- **The first run.** `SetupGate` is what the window shows before anything else: it reads
  `setup:status` and renders the wizard or the app, with the header inside the gate so a wizard is never
  framed by navigation into an app that is not set up. `SetupWizard` offers *fresh setup* and *skip*:
  fresh setup writes the profile through `profile:update` with the rate and the working days only —
  the operation keeps every value the request omits, so the shipped rate table and the seed's window are
  untouched. Either path ends with `setup:complete`; the wizard is not a route, so a completed app
  cannot navigate back to it. `/settings/data` is the reset screen: *Start over* asks for confirmation,
  clears the store to its seed and shows the wizard again.
- **No auto-imports.** Vue's APIs, the router, the composables and the app's own components are
  imported where they are used; nothing resolves a tag or a composable from a global name. `~/` is
  the one source alias, configured in `electron.vite.config.mts`, `vitest.config.mts` and
  `tsconfig.web.json`.
- **Components and icons are local.** `AppIcon` draws every glyph from `src/renderer/src/icons.ts`,
  which maps a named concept to a `@lucide/vue` import; the glyphs are tree-shaken into the renderer
  bundle. No icon is fetched at runtime and no icon name is a string.

## Renderer hardening

| Guard | Where |
|---|---|
| `contextIsolation`, `sandbox`, no `nodeIntegration` / `nodeIntegrationInWorker` / `nodeIntegrationInSubFrames` | `platform/window.ts` |
| `webviewTag` off, and `will-attach-webview` prevented | `window.ts`, `security.ts` |
| Window-open denied; `http`/`https`/`mailto` handed to `shell.openExternal`, every other scheme dropped | `security.ts`, `navigation-policy.ts` |
| `will-navigate` limited to the `app://bundle` origin | `security.ts` |
| Every permission request and check denied | `permissions.ts` |
| CSP header on every `app://` response | `protocol-rules.ts` |
| Single-instance lock that focuses the existing window | `platform/app.ts` |
| A frozen `window.api` with one method per declared operation, and no generic `invoke` | `src/preload/bridge.ts` |
| No `node:*`/builtin or `electron` import, static or `import(...)` | `eslint.config.mjs` (renderer block) |

## TypeScript programs

| Config | Covers | Node types |
|---|---|---|
| `tsconfig.node.json` | main, preload, contract, config files, `test/main` | yes |
| `tsconfig.web.json` | `src/renderer`, `src/contract` | `types: []`, no Vite client types |
| `tsconfig.test.json` | `test/renderer` | yes (Vitest is a Node tool) |

`src/renderer/src/env.d.ts` declares the asset modules by hand: `vite/client` drags Vite's Node-side
typings into the renderer program.

That is also why the compile-time half of "no Node in the renderer" holds: `import fs` in a component
fails to typecheck (`TS2591`), because `tsconfig.web.json` loads no Node types and no dependency
brings `@types/node` into the program. `vue-tsc -p tsconfig.web.json --listFiles | grep @types/node`
returns nothing, and keeps returning nothing only while that stays true. ESLint is the second guard,
because it also catches the import that never reaches the program: no `node:*`, no bare builtin, no
`electron`/`electron/*`, and no `import(...)` of any of them in a component. Add a dependency whose
types reference Node and the compile-time half narrows to ESLint again.

## Architecture rules

`.dependency-cruiser.cjs` encodes five rules, and `pnpm arch` fails on a violation:

1. `domain` and `usecase` may not import `store`, `platform` or `electron` (including Electron's
   own subpaths, `electron/main` and friends);
2. only `store` may import the SQLite driver (`node:sqlite`);
3. only `platform` may import `electron` (the preload bridge is outside `src/main` and is the one
   other place that touches Electron);
4. `contract` may not import Electron;
5. `contract` may not import a Node core module.

Rules 4 and 5 exist because the contract is what all three sides compile against: an Electron or
`node:fs` import there would put a platform inside the sandboxed renderer by proxy. Note
`tsconfig.web.json` includes `src/contract`, so those files also compile without Node typings.

`test/main/architecture.test.ts` runs the same config over `test/fixtures/depcruise/`, which holds
one deliberate violation per rule plus the two allowed imports, and asserts both the exact violation
list and the non-zero exit status CI depends on.

## Tests

| Project | Location | Environment |
|---|---|---|
| `main` | `test/main/**/*.{test,spec}.ts` | node |
| `renderer` | `test/renderer/**/*.{test,spec}.ts` | happy-dom |
| `browser` | `test/browser/**/*.{test,spec}.ts` | real Chromium (Playwright) |

Renderer tests mount `App.vue` with the real router, Pinia and Pinia Colada. They
cover routing, settings, earnings, reports, the first-run wizard's skip and fresh-setup paths, the
reset screen, and the error-to-form/toast mapping. The menu-bar suites pin each row and its
enablement, the About panel, tray clicks and refresh, and the commands that open the incident dialog
or report. Test fixtures under `test/fixtures/` are inputs, not test code.

Store tests use a real `.db` file in a temporary directory (`test/main/store/temp-store.ts`), because
WAL, backups and reopen behavior cannot be tested with `:memory:`. They cover pragmas, cascades,
constraints, NULL-folding uniqueness, the seed, migration transactions, backup copies, newer-file
refusal and each repository. The state tests cover seed comparison and reset, including rollback when
a write fails.

`test/main/golden/` replays the committed fixtures in `../../fixtures/golden/` through the real store,
use cases and operations. It checks response fields, calculations, decimal scales and refusal messages,
and asserts that every fixture is included in the case table.

Domain tests need no store or window. They cover exact decimal behavior, standby calculations across
spring-forward and autumn-back days, the day-entry cap and rate types, overtime segmentation and
midnight splitting, calendar-feed `.ics` cases, clock behavior around daylight-saving changes,
temporal parser rejections and the domain error-code table.

IPC tests use a fake registrar to check rejected inputs, result schemas, errors and unregistered
channels without launching Electron. Other suites exercise the real preload bridge and SQLite store,
and the calendar feed through a fake gateway. `test:e2e` drives the packaged app on macOS after
`pnpm package`.

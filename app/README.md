# Duty Tracker desktop app

Duty Tracker is a local macOS desktop app built with Wails v3 for managing on-call periods,
incidents, compensation rates, earnings and MyHR reports. Go owns the domain, the SQLite store and
the wire contract; a Vue 3 + Tailwind v4 renderer runs in WKWebView over `wails://` and reaches Go
only through generated Wails bindings behind a thin `window.api` adapter. The app also includes a
first-run setup wizard, a calendar-feed preview, a menu-bar extra and a Wails-native self-updater.

## Commands

Run from `app/`. Prerequisites: macOS 12+ arm64 for packaging and the smoke, Go 1.26, Node 26 (root
`.nvmrc`), pnpm 12.29, the pinned Wails CLI
(`go install github.com/wailsapp/wails/v3/cmd/wails3@v3.1.0`), `golangci-lint` for the full gate
and Playwright Chromium for the browser-mode suite.

```bash
pnpm --dir frontend install --frozen-lockfile
wails3 task dev                                   # dev window over wails://localhost:5173 with HMR
pnpm --dir frontend verify                        # the full gate (details below)
wails3 package GOOS=darwin GOARCH=arm64           # bin/Duty Tracker.app, ad-hoc signed
node scripts/smoke-packaged.mjs                   # package (unless --no-package), verify, smoke
node scripts/smoke-packaged.mjs --no-package      # verify + smoke on the existing bundle
node scripts/wails-bindings.mjs                   # regenerate frontend/bindings
node scripts/wails-bindings.mjs --check           # fail when frontend/bindings is stale/missing
node scripts/wails-sync-version.mjs               # sync package.json version to build assets
node scripts/wails-manifest-platform.mjs <manifest> [darwin] [arm64]  # set manifest platform/arch
node --test scripts/install-sh.test.mjs           # installer tests against a Wails manifest
node scripts/generate-money-vectors.mjs           # regenerate Go money vectors from decimal.js
sh scripts/install.sh --help                      # installer usage and options
```

Targeted frontend commands, all from `app/`:

```bash
pnpm --dir frontend lint          # ESLint, including the no-Node-in-the-renderer rule
pnpm --dir frontend typecheck     # tsc node project + vue-tsc web/test (runs bindings first)
pnpm --dir frontend arch          # dependency-cruiser renderer rules
pnpm --dir frontend test          # Vitest watch; add --run for one pass
pnpm --dir frontend test:renderer # happy-dom suites
pnpm --dir frontend test:browser  # real Chromium via @vitest/browser-playwright
pnpm --dir frontend test:coverage # all Vitest projects with coverage
pnpm --dir frontend sonar:report  # Vitest JSON -> Sonar test execution XML + lcov paths
pnpm --dir frontend build         # Vite build into frontend/dist (embedded by main.go)
pnpm --dir frontend bindings:generate
pnpm --dir frontend bindings:check
```

Targeted Go commands, from `app/`:

```bash
go test ./...                                   # all Go packages
go test -race ./...                             # race gate (verify runs this with coverage)
go test ./internal/arch                         # Go import-graph architecture test
go test -run TestName ./internal/domain         # one package / test
go vet ./... && golangci-lint run               # static checks (depguard included)
gofmt -l main.go main_test.go internal golden   # must print nothing
go build ./...                                  # builds all packages
```

`pnpm --dir frontend verify` runs the gate in this order: `gofmt` check, `go vet ./...`,
`golangci-lint run`, ESLint, bindings regeneration and freshness diff, `pnpm typecheck`, `pnpm
arch`, `go test ./internal/arch`, `node --test scripts/install-sh.test.mjs`, `go test -race
-covermode=atomic -coverprofile=coverage.out -json ./...`, all Vitest projects with coverage, Sonar
report generation (`coverage/go-test-report.json` and `coverage.out` for Go;
`frontend/coverage/test-results.json` converted to
`frontend/coverage/sonar-test-execution.xml` and `lcov.info` rewritten), renderer `vite build` and
`go build ./...`. A green local run means the same thing as a green CI `check` job.

`wails3 task dev` runs `wails3 dev -config ./build/config.yml -port 5173`. The Vite server is
pinned to `5173` with `strictPort`; HMR connects directly to `ws://localhost:5173` because the
Wails asset server rejects WebSocket upgrades. The page origin is `wails://localhost:5173` during
development and `wails://localhost` in production.

`wails3 package GOOS=darwin GOARCH=arm64` produces `bin/Duty Tracker.app`, ad-hoc signed with no
hardened runtime. It reads the version from `frontend/package.json`, syncs it into
`build/config.yml` and `build/darwin/Info*.plist` (via `scripts/wails-sync-version.mjs`) and
injects it into the Go binary as `desktop.AppVersion` with `-ldflags -X` (via the Taskfile's
`wails-sync-version.mjs --print`; a direct `go build` keeps the `0.0.0-dev` fallback), builds the
embedded renderer and Go binary, generates the icon from `build/appicon.png`, and assembles the
bundle with `CFBundleName`/`CFBundleExecutable` `Duty Tracker`, bundle identifier
`com.marcelorodrigo.dutytracker`, minimum macOS 12.0 and the package version in both version keys.

`node scripts/smoke-packaged.mjs` packages the app (unless `--no-package`), asserts the plist
metadata and ad-hoc/no-hardened-runtime signature with `codesign --verify --deep --strict`, runs
the app with `--smoke` on a throwaway profile, then copies the committed pre-existing legacy v3
database fixture (`internal/store/testdata/`) to an isolated directory, downgrades it to
`schema v3` with migration 4 pending, and runs `--smoke` again to prove migration, data
preservation and the `.v3.bak` backup. Any failed step exits non-zero.

## Layout

```
app/
├── main.go                 # composition root: embed frontend/dist, register app:command, wire
│                           #   store, use cases, IPC services, shell, updater and smoke
├── main_test.go
├── go.mod / go.sum         # module github.com/marcelorodrigo/duty-tracker/app, Wails v3.1.0
├── .golangci.yml           # depguard layer/shell/driver rules
├── sonar-project.properties
├── Taskfile.yml            # wails3 task dev/build/package/run/generate:bindings(:check)
├── build/
│   ├── config.yml          # Wails app info (productName, productIdentifier, version)
│   ├── appicon.png         # 1024 px bundle icon source
│   ├── Taskfile.yml        # build/install/bindings/icons/dev tasks
│   └── darwin/
│       ├── Info.plist / Info.dev.plist
│       ├── icons.icns
│       └── Taskfile.yml    # darwin build/package/codesign/run tasks
├── internal/
│   ├── contract/           # leaf wire types, ErrorCode/ErrorCodes, FieldIssue, AppCommandPayload
│   ├── domain/             # rules, AppError, money/time/date values, Clock (stdlib + decimal)
│   ├── usecase/            # orchestration, ports and row shapes (domain + contract only)
│   ├── store/              # SQLite seam, repos, embedded migrations, backup, resetToSeed
│   ├── gateway/            # calendar-feed HTTP gateway (domain + contract)
│   ├── ipc/                # Wails service methods: validate, dispatch, map errors
│   ├── updater/            # pure manifest endpoint/state policy + embedded public key
│   ├── desktop/            # Wails shell: window, theme, menu, tray, dialogs, hardening, smoke
│   ├── arch/               # import-graph architecture test
│   └── domain/testdata/    # money-vectors.json generated from decimal.js rules
├── golden/                 # Go golden replay over repo-root fixtures/golden/
├── frontend/
│   ├── index.html
│   ├── package.json        # sole version source; @wailsio/runtime + Vue/Vite/Vitest deps
│   ├── pnpm-lock.yaml
│   ├── vite.config.ts      # ~ -> src, Vue + Tailwind + Wails runtime plugin, port 5173
│   ├── vitest.config.mts   # renderer (happy-dom) + browser (Chromium) projects
│   ├── tsconfig*.json      # node, web (types: []), test programs
│   ├── eslint.config.mjs   # no Node in renderer, no Date in renderer, icon/clock rules
│   ├── .dependency-cruiser.cjs
│   ├── src/
│   │   ├── main.ts         # installs bridge before mounting Vue + Pinia + router
│   │   ├── bridge/         # generated-bindings adapter; frozen window.api + commands.on
│   │   ├── contract/       # renderer-owned constants/types, re-exported generated wire models
│   │   ├── api/            # call() envelope unwrapping, ApiError, fieldErrors, toasts
│   │   ├── queries/        # defineQueryOptions/defineMutation + keys; no component uses raw query
│   │   ├── composables/    # use* wrappers over queries/mutations
│   │   ├── components/     # App* wrappers, shell, dialogs, forms, tables
│   │   ├── pages/          # screens: Current, Periods, oncall/:id segments, Settings panes, 404
│   │   ├── router.ts       # hash-history routes
│   │   └── assets/         # Tailwind CSS, tokens.css (--titlebar-height: 44px, --canvas)
│   ├── test/
│   │   ├── renderer/       # happy-dom suites + support/mock-bridge + fixtures
│   │   ├── browser/        # real Chromium suites (Popover, Escape/toggle, hash navigation)
│   │   └── fixtures/       # shared test inputs (not test code)
│   ├── bindings/           # generated Wails bindings (git-ignored)
│   └── dist/               # renderer build output embedded by main.go
├── scripts/
│   ├── verify.mjs          # the full gate
│   ├── wails-bindings.mjs  # regenerate or --check frontend/bindings
│   ├── wails-sync-version.mjs
│   ├── smoke-packaged.mjs  # macOS packaged bundle assertions + --smoke
│   ├── sonar-test-execution.mjs
│   ├── install.sh          # release installer (published asset)
│   └── generate-money-vectors.mjs
├── fixtures/golden/        # at repo root: 80 files (79 fixtures + README), shared oracle
```

## Installing, updating, migrating and rollback

### Fresh install and repair

`scripts/install.sh` is published on each release and is the fresh-install path:

```bash
curl -fsSL https://github.com/marcelorodrigo/duty-tracker/releases/latest/download/install.sh | sh
```

It needs no `sudo` and shows no Gatekeeper prompt: the app is installed into
`~/Applications` (account-owned), and a `curl` download has no `com.apple.quarantine` attribute.
It reads the pure Wails Update Manifest at `latest.json`, selects the **first**
`platform: "darwin"`, `arch: "arm64"` entry in `artifacts[]`, and checks the listed `url` (must be
HTTPS), `size`, `digestAlgo` (must be `sha512`) and base64 SHA-512 `digest` against the downloaded
archive **before** unpacking. It refuses non-macOS and non-arm64 hosts, refuses an archive
containing anything other than exactly one `.app`, refuses to replace a running copy, unpacks with
`ditto` (symlinks and extended attributes are part of the ad-hoc signature), and replaces an
existing `~/Applications/Duty Tracker.app` atomically in place rather than nesting a copy. A failed
move restores the previous bundle. Its required tools are the macOS-shipped `curl`, `shasum`,
`ditto`, `pgrep`, `sysctl`, `base64` and `od` (plus `open` unless `--no-launch`).

Options go after `sh -s --` (a bare `| sh` discards them):

- `-h`, `--help` prints usage and exits 0.
- `--version <x.y.z>` (leading `v` optional) reads that release's own `latest.json` instead of the
  latest release's, with the same size/digest checks.
- `--no-launch` installs without opening the app.

Progress goes to stderr and the summary to stdout; colour is enabled only on terminal streams and
is disabled by `NO_COLOR` or `TERM=dumb`. Unknown options or malformed versions print usage to
stderr and exit 2 without downloading. Rehearsal overrides (`DUTY_TRACKER_RELEASES_URL` and
`DUTY_TRACKER_APPLICATIONS_DIR`) let tests install into a temporary apps directory without touching
`~/Applications` or the network. The installer cannot verify the manifest's Ed25519ph signature
(that needs the embedded public key and verifier); TLS to the release host authenticates the
download, and the app's own updater verifies signatures before swapping an installed bundle.

The `.zip` on the latest release is the manual path. A browser download carries the quarantine
flag, so its first launch goes through *Open Anyway*.

### Application updates

The app updates automatically in the background with no framework window. A packaged, non-smoke
launch runs one check once first-run setup completes, then hourly while the app runs (tray-only
included); development/unpackaged and `--smoke` launches configure an offline provider and never
contact the manifest URL. `internal/desktop/UpdatesController` owns the schedule, the persisted
automatic-updates switch (`app_setting.automatic_updates`, default on) and the status snapshot
pushed to the renderer as the typed `app:update` event (`contract.UpdateStatus`). When a newer
version is found the same flow downloads, verifies and stages it. The renderer surfaces that state
in Settings → Updates (current version, switch, **Check now**, progress/status, the manifest's
release notes and **Restart & Apply**), one persistent **Update ready** toast (Restart & Apply /
Dismiss, once per session), and a yellow attention dot on the Settings gear trigger, the Updates
menu row and the Settings nav row while the update is ready. The App menu and tray row read
"Check for Updates…" normally and "Restart & Apply Update…" while an update is ready; the tray
template icon swaps to its badge variant in the same state. Manual checks share the flow: up to
date shows a transient success toast, a failure a persistent failure toast, and background
failures are logged silently and retried on the next hour. There is no install-on-quit, no
persisted skip and no cross-launch staged update: quitting without applying re-checks and
re-downloads on the next launch.

The updater is configured with Wails' `endpoint` provider against the pure Wails Update Manifest
at:

```
https://raw.githubusercontent.com/marcelorodrigo/duty-tracker/updates/latest.json
```

The endpoint provider appends `platform=darwin&arch=arm64&version=<current>` to the request. Release
builds read the signed manifest from the static `updates` branch (overridable with the
`WAILS_STATIC_MANIFEST_URL` repository variable), because GitHub's release-download redirect drops
the query parameters; before publishing, the release workflow verifies the static endpoint
preserves them. Manifest
schema version 1 carries `version`, `channel`, `notes`, `publishedAt` and `artifacts[]`; `notes`
is the tag's release body (release-please's changelog-derived notes, or GitHub-generated notes for
a hand-cut tag) so the Updates pane shows the release notes; the
`darwin`/`arm64` artifact carries `url`, `filename`, `size`, `digestAlgo: "sha512"`, base64 SHA-512
`digest`, `signatureAlgo: "ed25519ph"` and the base64 Ed25519ph signature over the digest bytes.
Verification is fail-closed using the PKIX PEM public key embedded in the Go binary from
`internal/updater/updater.pub.pem` (`Config.PublicKey`); a missing/invalid signature, wrong key,
digest mismatch or non-newer version is refused. The manifest and artifact URLs are HTTPS; no
custom HTTPS-enforcing or archive-size-cap wrapper is layered over Wails' providers.

Wails stages the update in a `wails-update-*` sibling directory beside the running `.app` (its
parent must be writable) and uses `$TMPDIR` for helper files. On a failed swap or failed post-swap
validation the framework restores the installed bundle from its `.bak` copy. No update touches the
SQLite database.

### One-time migration for Electron 0.1.11 clients

The last legacy release was Electron 0.1.11. The first Wails release publishes a pure Wails Update
Manifest only; it carries no legacy manifest fields and is not signed with the old key. An installed
Electron 0.1.11 client fetches `latest.json`, fails its old schema check and stays working on its
current build — it is not broken.

Migration is a documented one-time manual step:

1. Quit Duty Tracker.
2. Re-run the install command once (`curl ... | sh`), or use the versioned install command.

The installer replaces `~/Applications/Duty Tracker.app` in place (same bundle identifier
`com.marcelorodrigo.dutytracker`, same product/binary/bundle name `Duty Tracker`, single top-level
`.app`), preserves the database at
`~/Library/Application Support/Duty Tracker/duty-tracker.db`, and opens the Wails build. The
existing database is migrated by the same embedded migrations without moving or resetting data; a
v3 database gets a `.v3.bak` copy after a WAL checkpoint before migration 4 runs. No Gatekeeper
prompt appears. On the first Wails launch, the app removes only the obsolete legacy updater cache
subtree `~/Library/Caches/com.marcelorodrigo.dutytracker/updater/`, leaving WebKit caches and the
data directory untouched. There is no `docs/migration/` directory; this section and the ticket
specification are the migration guidance.

### Rollback and recovery

The updater refuses older versions and offers no in-app downgrade or previous-version UI. Rely on
the framework's backup/restore on a failed swap, and fix a bad release forward. Manual recovery
options:

- Re-run the install command to repair/replace the bundle; user data is kept.
- Reinstall a prior Wails release with `install.sh --version <x.y.z>` (or its published zip);
  the published 0.1.11 zip remains the legacy manual path if a return to that build is ever
  required.
- If the store cannot be opened or upgraded, the app creates no window and shows one "Quit" error
  dialog after the run loop starts, logging the underlying error to stderr; restore the database
  from the `.v<n>.bak` copy or a manual backup after quitting.
- For a manual backup, quit the app and copy the whole `~/Library/Application Support/Duty Tracker/`
  folder; in WAL mode the last writes may live in `duty-tracker.db-wal` until close.

### Uninstall

Quit the app, remove `~/Applications/Duty Tracker.app`, and optionally remove
`~/Library/Application Support/Duty Tracker/`. Deleting only the bundle keeps the data for a
reinstall. Settings → Data resets the database to the shipped seed and starts setup again.

## Verifying the app by hand

Automated coverage lives in `pnpm --dir frontend verify` (Go + renderer + browser-mode suites) and in
`node scripts/smoke-packaged.mjs` (packaged app on macOS). The packaged smoke drives the real window
and WKWebView through the actual bridge and Go bindings: it completes first-run setup, creates a
period, logs an incident, asserts the earnings total (`263.64`), and walks one step of the MyHR
report. It runs twice: on a fresh temporary data directory and on the copied v3 pre-existing
database with migration 4 pending, asserting the `.v3.bak` backup, migrated `user_version = 4`, and
preserved profile, periods and incidents. A failure prints the failing stage and exits non-zero.

For a manual visual check, run `wails3 task dev` from `app/`, or launch the packaged bundle. The
first launch with no database shows the setup wizard; **Skip for now** or fresh setup writes
`setup:complete` and reveals the shell. Settings → Data resets the store to seed and returns to the
wizard. To inspect the database while the app is closed:

```bash
sqlite3 "$HOME/Library/Application Support/Duty Tracker/duty-tracker.db" \
  'select rate_category, count(*) from compensation_rate group by 1;'
```

The seed writes one `ONCALL_WEEKDAY_SATURDAY`, one `ONCALL_SUNDAY_HOLIDAY`, one `OVERTIME_BASE` and
72 `OVERTIME_ALLOWANCE` rows (75 total), with the three base rates at `0.0000`, `0.0000` and
`100.0000`.

## Go packages and architecture

The module is `github.com/marcelorodrigo/duty-tracker/app`. `main.go` is the composition root:
it embeds `frontend/dist`, registers the `app:command` typed event in `init()` so bindings
generation discovers it, builds the embed-backed asset handler and CSP middleware, opens the store
through `desktop.RunStartup` before any window exists, constructs the use cases and IPC services,
wires the shell (controller, menu, tray, dialogs, external opener, updater), registers all Wails
services with `application.ServiceOptions{MarshalError: ipc.MarshalError}`, and cleans up on
shutdown.

| Package | Imports allowed | Owns |
|---|---|---|
| `internal/contract` | stdlib only | wire/request/response structs, `ErrorCode`/`ErrorCodes`, `FieldIssue`, `AppCommandPayload` |
| `internal/domain` | stdlib + `shopspring/decimal` | rules, `AppError` + refusal constructors, money/date/time values, `Clock` |
| `internal/usecase` | `domain`, `contract` only | orchestration, consumer-side ports, row shapes |
| `internal/store` | `modernc.org/sqlite` (only importer) | database seam, repositories, migrations, backup, `resetToSeed` |
| `internal/gateway` | `domain`, `contract` | calendar-feed HTTP fetch |
| `internal/ipc` | `usecase`, `domain`, `contract` | one Wails service method per operation, validation, error mapping |
| `internal/updater` | stdlib | manifest endpoint, embedded public key, obsolete-cache cleanup |
| `main.go`, `internal/desktop` | `wails/v3/pkg/application` (only importers) | shell, window, theme, tray, menu, dialogs, assets, external opener, updater adapter |

`desktop.AppVersion` is stamped at package time from `frontend/package.json` by the Taskfile's
`-ldflags -X` and defaults to `0.0.0-dev` in a direct `go build`; the packaged smoke asserts the
binary reports the package version.

The gate is both `.golangci.yml` depguard rules and `internal/arch` (`architecture_test.go`), which
reads `go list -json ./...` from the module root and fails on any forbidden edge. `arch/rules.go`
also has synthetic tests proving each forbidden edge (including test imports and Wails
`pkg/application` outside the shell) is rejected and allowed edges pass. Keep the layer graph and
those tests in step when adding a package.

## The domain core

`internal/domain` holds rules with no I/O: it imports only the standard library and
`github.com/shopspring/decimal`. Money, dates, times and refusals are value logic; callers inject
a `Clock`.

- **Money.** `shopspring/decimal` wrapped in `domain/money.go`, never floats for stored or
  calculated amounts. Helpers mirror the former decimal.js rules: `FromStored`, `FromDouble`,
  `RoundMoney` (scale 2), `RoundHours` (scale 4), `RoundPercentage` (scale 5), `RoundRatePercentage`
  (scale 4), `ExactlyAtScale`, `Format`. Divisions use an explicit `DivRound` computed to 20
  significant digits; rounding modes are explicit (`HALF_UP` where the rules round half-up,
  `ROUND_DOWN` for the exact-scale assertion). `FromDouble` uses
  `strconv.FormatFloat(raw, 'g', -1, 64)` to match JavaScript's number-to-string conversion before
  applying `HALF_UP`. Characterisation vectors generated from the decimal.js rules live in
  `internal/domain/testdata/money-vectors.json` and are regenerated by
  `node scripts/generate-money-vectors.mjs`; `money_vectors_test.go` locks rounding, exactness
  refusals, division, `FromDouble` and formatting.
- **Temporal values.** `LocalDate`, `LocalTime` and `LocalDateTime` are custom value types ported
  1:1 with parsing, formatting, validation and civil arithmetic (`addDays`, `daysBetween`,
  `dayOfWeek`, `daysInMonth`). A value is the stored text with a parser and formatter; it never
  becomes an instant. Civil arithmetic walks the calendar with integers, so the 23-hour spring day
  and 25-hour autumn day are whole compensation days. Stored formats are `YYYY-MM-DD`, `HH:MM:SS`,
  `YYYY-MM-DDTHH:MM`; seconds are omitted from a `LocalTime` only when zero, and a timestamp's
  sub-minute part (`…T15:36:37.527185`) is preserved when present.
- **The clock.** `Clock` answers `now()` (a `LocalDateTime` to the minute, the store's precision),
  `today()` and `nowInstant()`, always in `Europe/Amsterdam`. `SystemClock()` is the production
  implementation; `FixedClock` freezes time in tests and golden replay. `time.Time` appears only
  at the edges (`Clock` instant, gateway deadlines); the Amsterdam zone loads from embedded
  `time/tzdata`, and no `domain` or `usecase` code uses `time.Local`.
- **API timestamps.** The store keeps a minute (`2025-12-15T14:00`), while operations echo
  timestamps with seconds (`2025-12-15T14:00:00`) because the golden fixtures compare that text.
  `domain/api_timestamp.go` is the one formatter; every operation that echoes a timestamp uses it.
- **Errors.** Methods return `(T, error)`. Refusals are a single `domain.AppError{Code, Message,
  Details []FieldIssue}` whose codes are enumerated in `internal/contract` (`ErrorCodes`). A Go
  test asserts every refusal constructor's code is in that list. Validation produces
  `VALIDATION_FAILED` with field issues; unexpected errors become `INTERNAL` without leaking the
  raw message.
- **Working days are a set with two orders.** `domain/working_days.go` reads the column's
  alphabetical CSV (`FRIDAY,MONDAY,…`) and answers in calendar order (`MONDAY,…`). A duplicate
  collapses on the way in, and response order never comes from request order.
- **The profile's rules.** `domain/engineer_profile.go` validates a non-empty day set, a work
  window that advances, a rate above 1, both standby percentages at least 0.001 and an incident.io
  feed URL, then the use-case defaults (`1.00`, `0.06700`, `0.08400`) and column scales.
  `domain/calendar_feed_url.go` carries the host and private-address rules message for message.
- **The rate table's rules.** `domain/compensation_rate.go` validates a day type, then both slot
  boundaries, compares `18:00` and `18:00:00` as one `LocalTime` slot, and supports the two slot
  spellings: `HH:mm` over the boundary and `HH:MM:SS` in the column. A percentage is written at
  `NUMERIC(10,4)` (`RoundRatePercentage`), one digit shorter than the profile's standby
  percentages, and refused once rounding would reach a million, which the column cannot hold.

### The profile's operations

The profile operations are `profile:create`, `profile:get`, `profile:update` and `profile:delete`:

- **Create** takes a set of days in any order and a work window; the rate, both percentages and the
  feed URL are optional and defaults fill missing values. It refuses a second profile with
  `PROFILE_ALREADY_EXISTS`, after field rules.
- **Update** writes the whole profile. A rate or percentage the request omits keeps the stored
  one; an absent `calendarFeedUrl` keeps the stored URL, while a blank one clears it. No profile is
  `PROFILE_MISSING`.
- **Delete** answers nothing and is not idempotent like period delete: a store with no profile
  answers `PROFILE_MISSING`.
- **The response** has no `createdAt`; that column is store history. The operation response and
  golden fixtures describe the profile fields only.

## The calculations

`onCallPeriods:calculate` returns day entries, `onCallPeriods:getEarnings` returns earnings and
`onCallPeriods:getReport` returns the report. Rules live in `internal/domain`; use cases read the
period, its holidays, the one profile, its incidents and the rate table without writing.

- **Day entries.** One per date from start date to end date inclusive. A boundary day is the part
  of the day outside the work window when it is a working day, and the rest of the day when it is
  not; an interior day is 24 hours; a period inside one day is the elapsed hours. A working day in
  the middle is capped at 15 with `capped: true`. A stored holiday is not a working day, so it is
  24 uncapped hours; its label is `Holiday` and its rate type `SUNDAY_HOLIDAY`, as Sunday's always
  is. Every hour goes through the ordered floating-point expression first, then `FromDouble`, then
  `HALF_UP` at scale 4; the Go standby tests pin this calculation.
- **Earnings.** Each standby line is hours × hourly rate × 160 × the day's percentage ÷ 100,
  rounded at scale 2. Each incident line prices its overtime entries at the base rate or their
  allowance percentage; an incident wholly inside working hours is absent, because the calculation
  refuses it rather than pricing zero. The grand total adds the two sums and rounds once more at
  scale 2. The `hoursSummary` text groups allowance hours by percentage, highest first.
- **Overtime.** `domain/overtime.go` calculates segments outside the work window, allowance slots
  inside each, the midnight split, and one claimable-hour floor per sub-segment. The rate type
  follows the day the incident started. `incidents:calculate` exposes those entries on their own,
  and `loadContext` reads the period once. Like every period calculation it refuses a missing
  profile (`PROFILE_MISSING`) rather than pricing an invented week; its answer carries the same
  `hoursSummary` sentence an earnings incident line carries, built once in `usecase` and printed
  as-is.
- **Report.** `onCallPeriods:getReport` combines day entries, the period's holidays and grouped
  overtime lines: the standby half is the same standby entries, the overtime half tags every
  incident's segments with its id. `domain/grouped_overtime.go` groups segments by date, option and
  allowance percentage, sums hours as claimed (never re-rounded), names each incident once per
  line, and keeps the order keys first appeared in. An incident wholly inside working hours is
  absent, as it is from earnings; an empty period is a valid report with zero incidents and no
  overtime lines. The body has no grand total, so the report reconciles through its lines: the
  standby half equals `onCallPeriods:calculate`, and grouped hours equal the `incidents:calculate`
  claims.

## The calendar feed

`calendarFeed:preview` is the one operation that leaves the machine: Go fetches and parses the ICS
feed. The three layers stay separate because each has its own failures:

- **The gateway** (`internal/gateway/calendar_feed.go`) runs `ValidateCalendarFeedURL` again before
  the request, refuses redirects (`http.ErrUseLastResponse`) rather than following one, maps
  `401`/`403`/`404` to `CALENDAR_FEED_AUTHENTICATION` and every other `4xx`/`5xx` to
  `CALENDAR_FEED_FETCH`, and caps the body at 1 MB from `Content-Length` and as bytes arrive.
  Requests have a 5-second deadline for connect/TLS/headers and a 10-second deadline for the full
  body. The HTTP client/doer is injectable, so tests prove status mapping without a socket.
- **The parser** (`internal/domain/calendar_feed.go`, `ical.go`, `ical_recurrence.go`): all-day
  events and `SECONDLY`/`MINUTELY`/`HOURLY` recurrences are dropped before expansion; other
  recurrences expand over `now − 1 year … now + 10 years`, capped at 1000 occurrences in feed
  order. Each time is the Europe/Amsterdam wall clock with seconds: an instant when the ICS named
  a zone, the written wall clock when it floated. The window is compared on that wall clock. A
  `RECURRENCE-ID` override that shares the master's UID replaces its occurrence's start, end and
  summary; an override from another series is ignored.
- **The use case** (`internal/usecase/calendar_feed.go`) reads the one profile, refuses a missing
  profile or missing URL with `CALENDAR_FEED_NOT_CONFIGURED` before any work, then answers two
  lists of at most 100: `upcoming` soonest-first from now on, and `past` most-recent-first inside
  the last twelve months. An event starting exactly now is upcoming; comparison is on
  `LocalDateTime` values, not text.

Parser tests read stored `.ics` inputs under `internal/domain/testdata` (and gateway/parser
fixtures); each file is an inspectable input alongside expected behaviour.

## The golden fixtures

`app/golden/` replays the files in the repository-root `fixtures/golden/` through the real store,
use cases and IPC handlers under the fixture clock, comparing answers field for field. The fixture
directory is kept at the repository root and CI is path-filtered on `fixtures/**` because these
tests read it.

The replay proves the boundary and, wherever a fixture reaches one, the calculation itself: list
and detail responses, holiday reads and replacements, profile and rate-table operations, day
entries, earnings, overtime and reports, including timestamps, holiday order, decimals at their
column scales and refusal messages. A fixture whose request the replay does not route fails rather
than passing quietly, and a test asserts that every golden fixture category (`period-*`,
`holiday-*`, `profile-*`, `rates-*`, `standby-*`, `earnings-*`, `report-*`, incident fixtures) is
covered by its case table — a fixture nobody replays is not an oracle.

Each fixture seeds through the operations the app answers: profile via `profile:create`, each
period via `onCallPeriods:create`, and each period's holidays via
`onCallPeriods:replaceHolidays`. Calculations therefore read the same stored holiday set that
fixture setup exercises. Money and percentages are exact decimal strings at stored scales; golden
assertions compare numeric values where spelling is not part of the response contract and assert
scale where formatting is. Hours are formatted at scale 4, money at scale 2, and rate percentages
at scale 4 or 5 according to their columns. Decimal equality ignores spelling (`15.5` and `15.50`
represent the same amount).

## The IPC spine and bindings

The renderer has one route to Go: a named operation. There is no Node access and no generic
`invoke(channel, payload)` on the window, so an operation the app did not declare cannot be reached
at all.

- **The contract.** `internal/contract` holds the wire request/response structs, `ErrorCode` /
  `ErrorCodes`, `FieldIssue`, `FailureError` and `AppCommandPayload`. Go is the single source of
  the wire contract: the exported service method signatures under `internal/ipc` and
  `internal/desktop` are what generates the TypeScript bindings. There are no Zod schemas, no
  hand-written operation schema map and no renderer-side validation preflight.
- **Generated bindings.** `wails3 generate bindings -ts -i` (or
  `node scripts/wails-bindings.mjs`) writes git-ignored `frontend/bindings/` with plain TS
  interfaces (`-i`) so wire values stay JSON-shaped. Bundles are regenerated before dev, typecheck,
  build, verify and CI; `node scripts/wails-bindings.mjs --check` fails when the directory is stale,
  missing or has unexpected files. The Vite plugin `wails('./bindings')` wires the generated event
  typings into `@wailsio/runtime`.
- **Services and errors.** Each operation is one method on a Wails service registered with
  `application.NewServiceWithOptions(..., application.ServiceOptions{MarshalError: ipc.MarshalError})`.
  `ipc.Execute` validates the request shape (`VALIDATION_FAILED` with field `FieldIssue`s),
  dispatches to the use case, preserves domain `AppError` codes, recovers panics and maps anything
  unexpected to `INTERNAL` with the fixed message `The operation failed unexpectedly.` The raw
  error is logged in Go and never crosses the boundary. `MarshalError` serialises
  `{code, message, details}` as the rejected call's cause.
- **The renderer adapter.** `frontend/src/bridge/` loads before Vue mounts (`main.ts` calls
  `installBridge()`). `operationNames.ts` lists the adapter-owned operation names and
  `operations.ts` has one exhaustive type-checked table mapping each name to its generated binding
  function; the compiler rejects an unmapped operation, a renamed/changed generated method or an
  extra key. `index.ts` builds and deep-freezes `window.api` with the same namespaces/methods as
  before (`profile.get`, `onCallPeriods.list`, …) plus `commands.on`. There is no generic `invoke`.
  On success it returns `{ ok: true, data }`; on rejection it decodes `error.cause` — the
  `{code,message,details}` object, or the first entry of an array of them — when the code is in
  `ERROR_CODES` and details are valid objects, and answers `{ ok: false, error: { code, message,
  details? } }`. An absent, malformed or unknown cause logs the failure and answers `INTERNAL`
  without leaking the raw error.
- **Operations.** `profile:create|get|update|delete`; `compensationRates:list|create|update|delete`;
  `onCallPeriods:list|get|create|update|delete|getHolidays|replaceHolidays|calculate|getEarnings|getReport`;
  `incidents:log|list|get|calculate|update|delete`; `calendarFeed:preview`; `clock:now`;
  `setup:status|complete|reset`; `theme:get|set`; `sidebar:set`; `external:open`; and the one
  clipboard write the report's copy uses, `clipboard:writeText`. Profile days
  answer in calendar order whichever order the request used. Pagination takes `page` and `size`
  with documented defaults/bounds; `sort` accepts `field`, `-field`, `field,asc|desc` or several
  sort keys joined with `;`, with a whitelist that answers `INVALID_PAGINATION` for an unsupported
  field. The period list appends `id ASC` as tie-breaker; rate and incident lists do not. Deletes
  that return no data do so explicitly; period updates and holiday pruning run in one transaction.
- **The clipboard.** `clipboard:writeText` is the only clipboard operation, and it is a write only.
  `internal/desktop/clipboard.go`'s `ClipboardService` is bound to the Wails application clipboard
  (`application.Clipboard.SetText`), because the renderer cannot write it: WebKit denies
  `navigator.clipboard` with every other permission. Empty text is `VALIDATION_FAILED` with field
  `text`; a platform refusal, or a service built without a writer, answers `INTERNAL` rather than
  claiming the report was copied.
- **Holidays.** `onCallPeriods:getHolidays` answers the stored set in date order;
  `replaceHolidays` replaces it whole in one transaction, so a failed write leaves the previous set
  intact, and answers the submitted set in request order. An empty array clears holidays. Refusals
  carry the offending row path: a date outside the period is `HOLIDAY_DATE_OUT_OF_PERIOD` with
  `holidays.<n>.date`; a repeated date is `HOLIDAY_ALREADY_REGISTERED` at the repeating row.
- **Incidents.** `incidents:log` validates name/window first, then the period, then the window
  inside it, then overlap; a missing period is `INVALID_INCIDENT` with `Period not found`. A window
  wholly inside working hours is accepted as a valid row, and `INCIDENT_DURING_WORKING_HOURS` is
  the overtime calculation's refusal. Overlap is strict on both sides so incidents sharing a
  boundary do not collide; `update` excludes the row being written. There is no future-time rule:
  a window anywhere inside its period (including scheduled periods and upcoming calendar-feed
  events) is valid. A repeated delete answers `INCIDENT_MISSING`; `log`/`update` answer the stored
  row.
- **Rate table.** `compensationRates:create` creates an `OVERTIME_ALLOWANCE` slot; duplicate
  lookup compares times as values so `18:00` collides with stored `18:00:00`, and the unique index
  is the backstop. `update` writes label and percentage only; `delete` refuses the three base rates
  with `PROTECTED_COMPENSATION_RATE`, and a missing id answers `COMPENSATION_RATE_MISSING`. A slot
  travels as `HH:mm` over the boundary and sits in the column as `HH:MM:SS`; percentages leave at
  `NUMERIC(10,4)`.
- **The clock.** `clock:now` answers the business wall clock to the minute
  (`YYYY-MM-DDTHH:MM`, the stored form) through the injected `Clock`. It is an operation because
  the renderer may not read the clock: home, past and detail screens ask what "now" is to label a
  period scheduled, active or past, and compare as text. `useNow` re-reads once a minute while a
  screen is open, exposes the read error and a retry, and keeps screen labels live across a
  handover.
- **Appearance.** `theme:get` answers stored `system|light|dark`; `theme:set` writes it and applies
  it immediately to native chrome and the window canvas (see *macOS shell*). The renderer only
  writes `<html data-color-scheme>` from the read and computes nothing; `tokens.css` holds the two
  canvas hexes, parity-tested against Go's `WindowCanvas`.
- **First run.** `setup:status`, `setup:complete` and `setup:reset` are the wizard's three
  operations: status says whether the shell shows the wizard, complete records the minute setup was
  finished/skipped, and reset puts the store back to its seed. Status is the store's answer rather
  than a remembered flag: it combines the `setup_completed_at` record and whether the store still
  holds only the seed (`!HoldsOnlySeed`). Either means setup is complete, so a store with periods
  but no setup record is not asked to set up again; reset clears both and makes the wizard due. All
  three take no input: finishing and skipping are the same write, because the seed is already a
  working default.
- **External opens.** `external:open` is the one operation that hands a URL to the default
  browser/mail client. It applies the `https`/`http`/`mailto` allowlist with a non-empty host (or
  mailto target), drops every other scheme, and returns `VALIDATION_FAILED` with field `url` when
  refused. The Settings WCA link and Help repository link go through it; no `target="_blank"`
  anchor remains.
- **Commands.** Go registers one typed event, `app:command` (`contract.AppCommandPayload`), in
  `main.go`'s `init()` beside service registration so bindings generation discovers it. The
  payload carries a `type` discriminator (`navigate`, `new-period`, `quick-open`, `window-state`,
  `toggle-sidebar`, `log-incident`, `open-report`) and optional typed fields. The adapter
  subscribes at module load with the generated `Events.On` and exposes `window.api.commands.on`;
  the renderer turns commands into routes/sheets/sidebar state. There is no startup command buffer,
  no `commands:ready` handshake and no retained-command replay: state the UI needs on mount is read
  through operations, and any startup command waits for Wails' window runtime-ready event in Go.
- **Sender trust.** `sidebar:set` trusts only the main window: the shell resolves the calling
  window from `ctx.Value(application.WindowKey)` (it alone imports `pkg/application`), and the
  trust check requires a non-empty main-window name (`main`) and matching window ID. Reports from
  any other sender or context are silently ignored. This is per-window, not per-frame.

Adding an operation means: contract types/codes in `internal/contract`, use case/service method in
`internal/usecase`/`internal/ipc` (and `internal/desktop` if shell-owned), validation, an adapter
entry in `frontend/src/bridge/operations.ts` and `operationNames.ts`, and regeneration of
bindings. `vue-tsc` and the bindings freshness check are the mismatch gate.

## The store

SQLite, one file, opened by `store.OpenStore(store.OpenStoreOptions{File: path})`. The composition
root chooses the path: `desktop.DatabasePath(application.Path(application.PathDataHome))` appends
`Duty Tracker` to the framework data-home path, yielding
`~/Library/Application Support/Duty Tracker/duty-tracker.db` (the same location used before the
Wails port). If the file cannot be opened or upgraded, startup creates no window and shows one
"Quit" error dialog after the run loop is live; a corrupt store is fatal, not a first-run flow.

- **The seam.** `Database` (`internal/store/database.go`) exposes `Exec`, `Prepare`, `Run`, `Get`,
  `All`, `Transaction` and `Close`. `sqlite.go` is the only file importing `modernc.org/sqlite`;
  it uses `database/sql` with `db.SetMaxOpenConns(1)`. Transaction ownership is tracked so nested
  calls from the owning goroutine join the transaction and a nested `Transaction` returns an
  error; every other goroutine waits.
- **Pragmas.** WAL and foreign keys are set in the DSN
  (`_pragma=journal_mode(WAL)&_pragma=foreign_keys(1)`) so every connection gets them. Foreign keys
  are off by default in SQLite, and an unenforced cascade silently leaves orphaned holidays and
  incidents when a period is deleted.
- **Every value as `TEXT`.** Money and percentages keep their stored scale (`0.06700`), times are
  `HH:MM:SS`, dates `YYYY-MM-DD`, timestamps Europe/Amsterdam wall-clock `YYYY-MM-DDTHH:MM`. There
  is no `REAL` column and no `DEFAULT CURRENT_TIMESTAMP`: SQLite's `now()` is UTC, so callers write
  the business clock's value. The seed writes the epoch because a seeded row is not a user action.
- **Migrations.** `internal/store/migrations/` holds `001-schema.sql` (tables/indexes),
  `002-seed.sql` (default profile and 75 rates), `003-rate-label.sql` (Monday–Saturday label uses
  an en dash) and `004-setup.sql` (the `app_setting` key/value table). They are embedded unchanged
  from the pre-port store. The runner reads `PRAGMA user_version`, refuses a file newer than the
  newest known migration, and applies all pending migrations in one transaction, bumping the
  version inside that same transaction so an upgrade lands whole or not at all.
- **Backup before migrating.** Before any pending migration (skipped at version 0) the store runs
  `wal_checkpoint(TRUNCATE)`; a `busy` result aborts the upgrade rather than writing a stale copy.
  It then copies the file to `<file>.v<version>.bak` (e.g. `duty-tracker.db.v3.bak`) and hand that
  path to the caller only as a side effect; the migration itself still runs in one transaction.
- **The unique index.** SQLite treats NULLs as distinct, so the rate index folds them with
  `COALESCE(overtime_day_type, ''), COALESCE(time_from, ''), COALESCE(time_to, '')`, keeping the
  three base rates unique against a second copy of themselves.
- **Settings and setup.** `app_setting (key, value)` stores `setup_completed_at` and
  `theme_preference` (default `system` when absent). `state.resetToSeed()` clears every table found
  in `sqlite_master` (so later migrations' tables are cleared without listing) in one transaction
  and rewrites the seed's five tables (profile, 75 rates, no periods/holidays/incidents), including
  dropping setup/theme settings so the wizard is due again.
- **Rows stay strings.** `records.go` describes table rows; repositories return strings, and
  turning `0.06700` into money or `2026-04-27T09:00` into a wall-clock value is the domain's job.

## Loading the renderer and hardening

The renderer loads over Wails' `wails://` scheme, not `file://` or a remote URL. Production is
`wails://localhost`; development is `wails://localhost:5173` with the Vite dev server fixed at
`http://localhost:5173`. `main.go` builds `desktop.WebAssets` with the embed-backed `frontend/dist`
filesystem (or the pinned dev-server URL) and passes `AssetOptions{Handler, Middleware}` to
`application.Options`.

- **CSP.** `ContentSecurityPolicy(devServerURL)` is installed outermost as `AssetOptions.Middleware`
  so it wraps `/`, hashed assets, missing paths (404s), Wails runtime routes and dev-proxy
  responses. Production policy: `default-src 'self'; script-src 'self'; style-src 'self'
  'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; object-src
  'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`. Development adds only the
  pinned Vite WebSocket origin (`ws://localhost:5173`) to `connect-src`; nothing allows
  `'unsafe-eval'`. Inline styles remain allowed because Vue's `:style`/`v-show` bindings use inline
  style attributes.
- **Asset containment.** `AppRequestTarget` accepts only the configured app origin (case-insensitive
  scheme/host, rejects userinfo and look-alikes) and hands on only path/query. `AppPathFor`
  percent-decodes once, maps `/` to `index.html`, and refuses anything resolving outside the
  renderer root (`..`, encoded traversal, absolute paths, prefix look-alikes). `DevServerRequestURL`
  fixes scheme/host to the one configured dev server and rejects userinfo/other origins, so a
  protocol-relative-looking path cannot steer the proxy. Table tests cover the same cases as the
  previous rules.
- **Threat-model note (accepted reduction).** On Wails v3.1.x macOS installs no
  `decidePolicyForNavigationAction` delegate and load events cannot veto a load, so a same-frame
  navigation away from `wails://` is neither prevented nor observed by the app. Containment relies
  on the CSP above and on the app rendering only app-owned templates with no untrusted or remote
  content (Vue escapes local data; no raw HTML, iframes or remote content is rendered). Revisit
  this reduction only if the app ever renders untrusted HTML or remote content. `IsInternalURL`
  (production `wails://localhost`, dev `wails://localhost:5173`) is ported as pure data with tests,
  ready for a future upstream navigation hook; no renderer interception is used as a security
  boundary and no Wails fork/patch is required.
- **Permissions.** The main window's `Permissions` map denies all five Wails permission types:
  camera, microphone, geolocation, notifications and clipboard read. Wails enforces camera/mic via
  its media-capture delegate; the other three are denied by WKWebView defaults without prompting.
  Production `Info.plist` carries no `NSCameraUsageDescription`, `NSMicrophoneUsageDescription` or
  `NSLocationWhenInUseUsageDescription`, so `navigator.mediaDevices` is not exposed. Recorded
  quirks: geolocation `permissions.query` misleadingly reports `prompt` while
  `getCurrentPosition` fails immediately, and `Notification.permission` stays `default` while
  `requestPermission()` returns `denied`; clipboard read rejects with `NotAllowedError`.
- **External links.** All external browser opens go through `external:open` and its
  `https`/`http`/`mailto` allowlist; the Help menu repository URL uses the same `OpenExternalURL`
  helper instead of the raw browser manager. `SettingsAllowancePage`'s WCA reference uses a button
  and `useExternalLink`; there is no `target="_blank"` left in the renderer.
- **No Node in the renderer.** `tsconfig.web.json` loads `types: []` (and no Vite client types, so
  asset modules are declared in `src/env.d.ts`); `eslint.config.mjs` bans `node:*`, Node builtins
  and dynamic imports of them in `src/**`. `vue-tsc -p tsconfig.web.json --listFiles | grep
  @types/node` stays empty. Dependency-cruiser (`pnpm arch`) also forbids core modules in `src/`
  and imports of `test/` from `src/`.

## macOS shell

The shell lives in `main.go` (composition) and `internal/desktop`. It is the only importer of
`github.com/wailsapp/wails/v3/pkg/application`.

- **Window.** `WindowOptions` uses `Name: "main"`, title `Duty Tracker`, 1280×800 initial and
  960×640 minimum, `Hidden: true`, URL `/`, `MacTitleBarHiddenInset` with
  `InvisibleTitleBarHeight: 44`, and the resolved canvas background. `MainWindowController` creates
  the window on demand, shows it only after `WebViewDidFinishNavigation` once visible was requested,
  toggles hide/show, recreates after close, emits `window-state` on full-screen changes, resends
  window state after every reload, and applies theme changes. `ApplicationShouldTerminateAfterLastWindowClosed`
  is false while the tray exists; with no tray, closing the last window quits.
- **Title band.** The 44 pt drag band is empty. The sidebar toggle sits below it, not inside it;
  `TitlebarHeight = 44` in Go and `--titlebar-height: 44px` in `tokens.css` are parity-tested.
  Accepted deviation: Wails' hidden-inset preset places the traffic lights **1 pt right and 4 pt
  lower** than the old window did; no private AppKit traffic-light calls are used.
- **Theme.** `theme:get`/`theme:set` persist `system|light|dark`. A macOS-only cgo/AppKit bridge
  (`appearance_darwin.go`, build-tagged `darwin && cgo && !purego`; non-darwin/no-cgo is a no-op)
  sets `NSApp` appearance to `NSAppearanceNameAqua` (light), `NSAppearanceNameDarkAqua` (dark) or
  `nil` (system). It runs on startup and on every write, so native chrome and
  `prefers-color-scheme` follow immediately without recreating the window. `WindowCanvas` resolves
  the opaque window background from the preference and OS dark-mode state, repainting on
  `events.Common.ThemeChanged`; the renderer's `data-color-scheme` and `light-dark()` CSS keep
  working. The existing theme applier use case stays the single call site.
- **Tray.** The menu-bar extra (embedded template PNG and @2x bytes in `tray_assets.go`, pure alpha)
  toggles the window on left click, opens a status menu on right click, refreshes on a 60-second Go
  ticker and on window focus, rebuilds menu rows from Go data, and is destroyed on quit. A tray
  creation failure is logged and the app starts without a tray (then last-window close quits).
  Accepted deviations: **no tray tooltip** (Wails' `SetTooltip` is a macOS no-op) and **macOS's
  default menu-bar position each launch** (no `NSStatusItem` autosave API). The menu's first row
  carries the same status line: `On call until 12 Jan 14:00`, `On call from 05 Jan 14:00` or `No
  on-call period`; Log incident/Open report are enabled whenever a period exists (in progress or
  scheduled).
- **Application menu.** App/File/Edit/View/Window/Help with native roles, accelerators in Wails
  syntax including `Ctrl+Cmd+S`, `CmdOrCtrl+N`, `CmdOrCtrl+K`, `CmdOrCtrl+,`, `CmdOrCtrl+1/2/3`,
  `CmdOrCtrl+Q`, `CmdOrCtrl+W`. The menu rebuilds when reported sidebar state changes (label
  Toggle/Hide/Show Sidebar, disabled until known). About is the native macOS standard panel fed by
  `Info.plist` name/icon/version; Help opens the GitHub repository through the external allowlist;
  Check for Updates… calls the updater off the main thread; Reload/Toggle Developer Tools appear
  only when unpackaged.
- **Dialogs.** `internal/desktop/dialogs.go` exposes the app-level dialog wrapper capped at **four
  buttons** (macOS `NSAlert` limit; Wails truncates at four, reverses visual order while preserving
  add-order callback indices). It maps title/message, sets default/cancel explicitly, and wraps a
  callback in a channel only where an answer is awaited (`Ask`); `Show` never blocks. On a store
  open/migrate failure the shell creates no window and shows one error dialog titled `Duty Tracker
  could not start` with a single default `Quit` button after
  `events.Mac.ApplicationDidFinishLaunching`; clicking Quit calls `app.Quit()`, and the underlying
  error is logged to stderr. It never calls `MessageDialog.Show()` synchronously during service
  startup.

## The self-updater, release pipeline and installer

The app updates with Wails' first-party updater (`app.Updater`) driven headlessly
(`updater.WindowNone`) by the shell's `UpdatesController`; there is no framework update window,
custom manifest signer or swap script in the repository.

- **Manifest.** Every release publishes `latest.json`, a pure **Wails Update Manifest** (schema
  version 1) generated by `wails3 updater manifest` with `-version`, `-channel stable`,
  `-url-prefix` pointing at the release's GitHub download URL, and `-output dist/latest.json`. It
  carries `version`, `channel`, `publishedAt` and `artifacts[]`; the single darwin/arm64 artifact
  names the zip's `url`, `filename`, `size`, `digestAlgo: "sha512"`, base64 SHA-512 `digest`,
  `signatureAlgo: "ed25519ph"` and base64 Ed25519ph signature over the digest bytes. No legacy
  top-level fields are published.
- **Signing key.** The keypair is generated once with `wails3 updater genkey` (PKCS#8 PEM private
  key, PKIX PEM public key). The private key is the GitHub Actions secret
  `WAILS_UPDATER_PRIVATE_KEY` (never committed); the public key is embedded in the binary from
  `internal/updater/updater.pub.pem` and passed as `updater.Config.PublicKey`. The old signing
  script and old key path are deleted. Rotating the key means a new release build with the new
  public key embedded (old clients cannot verify newer manifests signed by a different key until
  they have that key; plan rotation deliberately).
- **Client verification.** `desktop.ConfigureUpdater` configures `app.Updater.Init` with the
  endpoint provider (`endpoint.New(endpoint.Config{URL: ManifestURL})`) in packaged launches (an
  offline provider in development/`--smoke`), the embedded public key, the current version from
  `internal/desktop/updater.go` (`AppVersion`, injected from `frontend/package.json` at package
  time; fallback `0.0.0-dev` in direct builds) and `updater.WindowNone`. No framework
  `CheckInterval` is set: `internal/desktop/updates.go` owns the launch check, the hourly timer,
  setup gating and the automatic switch. Wails' own verification fails closed: a missing signature, wrong key,
  digest mismatch or non-newer version is refused. Staging uses a `wails-update-*` sibling
  directory beside the running `.app` and `$TMPDIR` helpers; helper files/backups are managed by
  the framework, which restores the `.bak` copy on a failed swap.
- **Release workflow** (`.github/workflows/release.yml`): release-please runs in manifest mode for
  `app/frontend` (config unchanged); the `publish` job runs on macOS on a `v*` tag or draft rerun.
  It checks out the tagged commit, asserts the tag (without leading `v`) equals
  `app/frontend/package.json`'s version, installs frozen Node deps and the Wails CLI pinned from
  `go.mod`, packages with `wails3 package GOOS=darwin GOARCH=arm64` (which syncs the version assets
  and stamps `AppVersion`), and verifies the ad-hoc signature/no hardened runtime. It zips the single
  `.app` with `ditto -c -k --keepParent --norsrc --noextattr` into
  `DutyTracker-<version>-arm64.zip`, runs `node scripts/smoke-packaged.mjs --no-package` (which also
  asserts the binary reports the package version), generates and signs `dist/latest.json` with
  `WAILS_UPDATER_PRIVATE_KEY`, then runs
  `node scripts/wails-manifest-platform.mjs dist/latest.json darwin arm64` to add the explicit
  platform/arch fields the CLI leaves unset for this artifact name. It verifies the manifest with
  `wails3 updater verify -manifest dist/latest.json -publickey internal/updater/updater.pub.pem -dir dist`,
  and before publishing checks that the static manifest endpoint preserves the endpoint provider's
  appended `?platform=darwin&arch=arm64&version=…` query parameters (the `updates` branch manifest,
  overridable with the `WAILS_STATIC_MANIFEST_URL` repository variable). It publishes
  `DutyTracker-<version>-arm64.zip`, `latest.json` and `scripts/install.sh` through the existing
  draft/published/rerun asset logic, publishes the draft as `latest`, and writes the signed manifest
  to the `updates` branch; no DMG is produced. A published tag is immutable.
- **CI packaging.** `.github/workflows/ci.yml`'s macOS `e2e` job runs the same package, codesign
  verification (identifier `com.marcelorodrigo.dutytracker`, `flags=adhoc`, no runtime) and
  `node scripts/smoke-packaged.mjs --no-package`. Ubuntu `check` runs the full `pnpm verify` gate
  with GTK/WebKit build dependencies and SonarCloud scan.
- **Installer.** `scripts/install.sh` is described under *Installing, updating, migrating and
  rollback*: it reads the Wails manifest `artifacts[]` entry for darwin/arm64, verifies size and
  SHA-512 digest before unpacking, replaces the app atomically in place, keeps `--help`,
  `--version`, `--no-launch`, colour/`NO_COLOR`, refusal checks and rehearsal environment
  overrides, and drops all legacy manifest parsing. The obsolete legacy updater cache subtree is
  cleaned once by the app on first launch; the database path and bundle identity are unchanged.
  Rollback relies on the framework's `.bak` backup/restore and fixing forward, with manual
  reinstall of a prior release zip as the recovery path; there is no in-app downgrade UI.

## The renderer

The renderer is a Vue 3 application in `frontend/src` with hash-based routing, Pinia + Pinia
Colada caching, and the `App*` wrapper layer over ui-sdk components.

- **Routes and history.** `router.ts` uses `createWebHashHistory`. Routes cover home/current,
  past periods, `oncall/new`, `oncall/:id` with `edit`/`earnings`/`report` segments, `/settings`
  redirecting to its panes (`profile`, `allowance`, `feed`, `data`, `updates`), the calendar-feed preview, and
  a 404 catch-all. Hash history is deliberate: there is no server-side route fallback under
  `wails://`.
- **Shell.** `App.vue` wraps the screens in `SetupGate` → a grid with the empty 44 px title-band
  drag region, source list/sidebar and workspace around `<RouterView>`. The sidebar holds two
  stateless destinations (`Current`, `Periods`) from `destinations.ts`; the 44 px band holds no
  control. The sidebar toggle sits below the band and the footer's icon-only menu (`ShellFooterMenu`)
  opens the five `SETTINGS_PANES` as the single entry into Settings. While a Settings
  pane is open, `SettingsSourceList` replaces the lockup and source list with `Back to app` and the
  five pane rows; Back returns to the previous non-Settings destination (default `Current`). The
  sidebar has a 64 px rail below 1080 px and remembers its preferred width in local storage. The
  update UI is the persistent **Update ready** toast, the yellow dot on the gear trigger and Updates
  rows, and the Updates pane; there is no separate sidebar banner.
- **Typed client.** `main.ts` imports CSS and `installBridge()` before creating the app with
  Pinia, Pinia Colada and the router; after mount it reads `theme:get` to write
  `<html data-color-scheme>` via `color-scheme.ts`. `api()` returns `window.api`; `call()` in
  `api/index.ts` is the one place the result envelope is unwrapped (`ok: true` → data, `ok: false`
  → `ApiError` with code/message/details). `fieldErrors()` maps details by dotted field path;
  `rethrowFieldFailure()` sends failures naming a field (validation or a domain refusal with
  details) to the form; other refusals toast in the mutation (`reportFailure`) and successful
  mutations confirm with `reportSuccess`. There is no `$fetch`, no second client and no Zod
  validation.
- **Query layer.** `queries/` holds `defineQueryOptions`/`defineMutation`, paged fetchers and
  `keys.ts`. `composables/` wraps them with `data`/`pending`/`error`; components never call
  `useQuery`/`useMutation` directly. Pinia Colada owns caching/invalidation; optimistic writes use
  `utils/mutationGuard.ts` (`reconcileWrite` refuses stale write overwrites). Mutations reconcile
  their `QUERY_KEYS` entry and invalidate dependent calculations (`earnings`,
  `onCallPeriodReport`, `incidents`, and calendar-feed preview when a profile URL changes).
- **Period and incident screens.** `useOnCallPeriods` pages periods with `useInfiniteList` and
  splits using `clock:now` into active/next, scheduled and ended. The create/edit form validates
  inline against field-naming failures (including holiday rows like `holidays.<n>.date`), replaces
  holidays whole, and preserves a stored row's sub-minute part when the displayed minute range did
  not move. The incident section pages incidents and prints `incidents:calculate` overtime summaries;
  `useIncidentForm` applies the domain's name/order/period-bounds rules (no future rule) and marks
  failures on inputs rather than toasting them. An incident wholly inside working hours is a valid
  row the calculation refuses and whose row explains why.
- **Money and report screens.** `PeriodEarningsSegment` prints `onCallPeriods:getEarnings` exactly
  as answered (hours scale 4, amounts scale 2, grand total) without adding figures of its own.
  `PeriodReportSegment` prints `onCallPeriods:getReport` grouped by rate type (`WEEKDAY_SATURDAY` →
  *Monday-Saturday*, `SUNDAY_HOLIDAY` → *Sunday/Holiday*), grouped overtime lines with incident
  names, holidays used, and a `CappedDayMark` badge for capped 15-hour days. `utils/myhr.ts` owns
  the MyHR option spellings; `Copy for MyHR` serializes the answer as JSON and writes it through
  `clipboard:writeText`, and `Enter in MyHR` opens the report walk sheet.
- **Settings screens.** `ProfileForm`/`useProfileForm` edit the one profile and keep decimals as
  text; the form adds only checks that cannot leave the window and asks confirmation above a 200
  rate. `AllowanceTable` pivots the 72 rate rows into 24 slots × 3 day types and edits cells
  through an explicit idle/editing/saving state machine; duplicate slot errors are printed under
  the add form. `SettingsFeedPage` owns the profile URL field and the calendar-feed preview; saving
  the URL enables the preview query, and **Add incident** calls `incidents:log` against the current
  period when one exists, for past or upcoming events alike. The settings URL uses
  `useExternalLink`/`external:open` for the WCA reference.
- **First run and reset.** `SetupGate` holds the window until `setup:status` answers, then shows
  the wizard or the shell; its band is empty like the shell's. `SetupWizard` offers fresh setup
  (writes profile via `profile:update` with rate/days only, preserving seed values otherwise) and
  skip; both finish with `setup:complete`. `/settings/data` is the reset pane: after confirmation
  it calls `setup:reset` to clear the store to seed and return to the wizard.
- **No auto-imports and local icons.** Vue APIs, router, composables and components are imported
  where used; `~/` is the only source alias (configured in `vite.config.ts` and tsconfig files).
  `src/icons.ts` maps each icon concept to a `@lucide/vue` glyph and `AppIcon` is the only
  component drawing one; ESLint admits `@lucide/vue` only there. `AppLogo` draws the mark as one
  inline SVG in `currentColor`.

## Accepted deviations and threat model

- **Threat-model note:** on Wails v3.1.x, same-frame navigation away from the `wails://` origin is
  not prevented or observed; the app does not install a navigation-policy delegate or add renderer
  interception as a security boundary. Containment relies on the CSP (`default-src 'self'`,
  `script-src 'self'`, `object-src 'none'`, `base-uri 'none'`, `form-action 'none'`,
  `frame-ancestors 'none'`), on rendering only app-owned templates with no untrusted or remote
  content, and on routing every external open through `external:open` with the
  `https`/`http`/`mailto` allowlist. `IsInternalURL` is ported as pure data/tests ready for a
  future upstream navigation hook.
- **Recorded deviations:**
  - Traffic lights sit **1 pt right and 4 pt lower** than the old window's position (Wails'
    hidden-inset preset; no private AppKit traffic-light calls).
  - **No tray tooltip** (Wails' `SetTooltip` is a macOS no-op) and **macOS's default menu-bar
    position on each launch** (no autosave API); the first menu row shows the status instead.
  - **About is macOS's native standard panel**, fed from `Info.plist` (no custom About window).
  - **Dialogs are capped at four buttons** (macOS limit); the app never relies on a fifth.
  - **The sidebar toggle sits below the 44 px title-bar drag band**; the band itself holds no
    controls.
  - **WebKit denies geolocation, notifications and clipboard by default** without prompting, while
    `permissions.query({name:'geolocation'})` misleadingly reports `prompt` and
    `Notification.permission` stays `default` (camera/microphone are denied by the Wails media
    permission map and have no `Info.plist` usage strings).

## TypeScript programs and architecture rules

| Config | Covers | Node types |
|---|---|---|
| `tsconfig.node.json` | `vite.config.ts`, `vitest.config.mts` | yes |
| `tsconfig.web.json` | `src/**/*.ts`, `src/**/*.vue`, generated `bindings/**/*` | `types: []`, no Vite client types |
| `tsconfig.test.json` | `test/renderer`, `test/browser`, `test/fixtures`, renderer sources | yes (Vitest runs in Node) |

`tsconfig.web.json` loads no Node types, so `import fs` fails typecheck; `eslint.config.mjs` is the
second guard and bans `node:*`, Node builtins and dynamic imports of them in `src/**` (with the
clock and icon rules). `.dependency-cruiser.cjs` (`pnpm arch`) enforces two renderer rules:
`src/` may not import core modules, and `src/` may not import `test/`. The Go side has its own
`internal/arch` import-graph gate plus depguard.

## Tests

| Suite | Location | Environment |
|---|---|---|
| Go package/unit/integration tests | `internal/**/*_test.go`, `main_test.go`, `golden/*_test.go` | `go test`, real files in `t.TempDir()`, race in verify |
| Go golden replay | `app/golden/` | real store + use cases + IPC over root `fixtures/golden/` |
| Go architecture gate | `internal/arch/` | `go list -json ./...` over the real module |
| Renderer suites | `frontend/test/renderer/**/*.test.ts` | happy-dom, `support/mock-bridge` |
| Browser suites | `frontend/test/browser/**/*.test.ts` | real Chromium via Playwright |
| Packaged smoke | `scripts/smoke-packaged.mjs` | macOS arm64 bundle + `--smoke` |
| Installer tests | `scripts/install-sh.test.mjs` | Node test runner, stubbed macOS tools |

Renderer tests mount the real `App.vue` with router/Pinia/Pinia Colada and the bridge stub; they
cover routing, settings, earnings, reports, first-run wizard/skip/setup, reset, errors-to-form/toast,
shell/band, sidebar/peek, commands, theme/canvas tokens, calendar feed and the report walk. Browser
suites prove what happy-dom cannot: native Popover top layer, real Escape/toggle and hash-history
navigation in Chromium. `frontend/test/fixtures/` are inputs, not test code.

Go tests are colocated with each layer. Domain tests cover exact decimals and vectors, standby
hours across DST days, day-entry caps/rate types, overtime segmentation/midnight splits, calendar
feed `.ics` cases, clock behaviour and refusal codes. Store tests open real `.db` files in temporary
directories to cover pragmas, cascades, constraints, NULL-folding uniqueness, seed state, migration
transactions, backup copies, newer-file refusal and repositories. IPC tests cover validation,
error-code preservation, `MarshalError` payload shape, sender trust and unregistered operations
without launching Wails; desktop tests cover window/controller, theme/canvas, tray/menu, dialogs,
hardening, startup ordering, updater config/verification and smoke args/outcome. The packaged smoke
asserts bundle metadata/codesign and walks the real UI flow through Wails bindings, Go store and
migrations, including the pre-existing v3 migration and `.v3.bak` backup, exiting non-zero on any
failure. `node --test scripts/install-sh.test.mjs` exercises `scripts/install.sh` against a Wails
manifest fixture with stubbed macOS tools: refusal cases, darwin/arm64 artifact selection,
wrong-size/digest rejection, `--version`/`--no-launch`, and in-place replacement without nesting.
`pnpm --dir frontend verify` runs the gate; macOS `e2e` CI and the release job run the packaged
smoke because packaging and codesign require macOS.

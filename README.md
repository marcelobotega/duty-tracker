# Duty Tracker

A macOS desktop app that tracks on-call shifts and incident work, calculates what the period is
worth, and produces the report to enter in MyHR. It is a local Wails v3 app: Go and SQLite behind a
Vue renderer in one window, with no server, account or telemetry.

[![Quality Gate](https://sonarcloud.io/api/project_badges/measure?project=marcelorodrigo_dutytracker&metric=alert_status)](https://sonarcloud.io/summary/new_code?id=marcelorodrigo_dutytracker)
[![Coverage](https://sonarcloud.io/api/project_badges/measure?project=marcelorodrigo_dutytracker&metric=coverage)](https://sonarcloud.io/summary/new_code?id=marcelorodrigo_dutytracker)

![Duty Tracker period workspace with four logged incidents and their overtime](docs/images/period.png)

After an on-call week you report standby days and incident hours to MyHR. The claim depends on the
day, the time of day, public holidays, your working hours, and how long each incident ran. Duty
Tracker records the week while it happens, applies the compensation rules, and tells you what to
enter.

## Install

macOS 12 or later on Apple Silicon. The installer writes to `~/Applications`, needs no administrator
prompt, and shows no Gatekeeper dialog:

```bash
curl -fsSL https://github.com/marcelorodrigo/duty-tracker/releases/latest/download/install.sh | sh
```

Options go after `sh -s --` (a bare `| sh` discards them). `sh -s -- --help` lists them all:

| Option | Effect |
|---|---|
| `--version <x.y.z>` | Installs that release instead of the latest one (reads that release's Wails Update Manifest). |
| `--no-launch` | Installs without opening the app. |

The installer reads the pure Wails Update Manifest (`latest.json`): it selects the
`platform: "darwin"`, `arch: "arm64"` artifact, checks the archive's `size` and SHA-512 `digest`
before unpacking it with `ditto`, replaces any existing `Duty Tracker.app` in place (never nests a
second copy), and launches it. It refuses a non-macOS or non-arm64 host and a running copy of the
app. Re-running the same command is the repair path when an update cannot replace the bundle; your
data is kept. The `.zip` on the [latest
release](https://github.com/marcelorodrigo/duty-tracker/releases/latest) is the manual path. A
browser download carries the quarantine flag, so its first launch goes through *Open Anyway*.

## Migrating from Electron 0.1.11

Electron 0.1.11 was the last release before the Wails port. Installed Electron clients keep running
unchanged: they fetch `releases/latest/download/latest.json`, do not recognise the pure Wails Update
Manifest, and stay on their current build. Updating them is a **one-time manual step**:

1. Quit Duty Tracker.
2. Re-run the install command above (or the versioned install command if you prefer).

The installer replaces `~/Applications/Duty Tracker.app` in place under the same bundle identifier
`com.marcelorodrigo.dutytracker` and product/bundle name `Duty Tracker`. The database at
`~/Library/Application Support/Duty Tracker/duty-tracker.db` is preserved and opened by the Wails
build, including its existing migrations, WAL mode, foreign keys, periods, incidents, holidays,
rates, profile and settings. The install needs no Gatekeeper prompt. On first Wails launch the app
removes only the obsolete legacy updater cache subtree
(`~/Library/Caches/com.marcelorodrigo.dutytracker/updater/`); WebKit caches are untouched. There is
no `docs/migration/` directory: the migration is this one documented step.

## Updates and rollback

The App menu has **Check for Updates…**, which runs Wails' updater and opens the framework's
built-in update window (release notes, progress, Install / Skip / Remind / Cancel). The updater
checks `https://github.com/marcelorodrigo/duty-tracker/releases/latest/download/latest.json` with
the endpoint provider, verifies the manifest and artifact fail-closed (SHA-512 digest plus an
Ed25519ph signature over the digest using the public key compiled into the app), refuses anything
that is not newer, and stages the update beside the app. There is no periodic check, no install on
quit, no persisted skip and no automatic-updates switch; Skip and Remind have the framework's
in-memory behaviour for the session. The update window does not change the database.

The framework updater backs up the installed bundle to a sibling `.bak` and restores it if the
swap or post-swap validation fails. There is no in-app downgrade or previous-version UI: fix a bad
release forward, or manually reinstall a prior release from its published assets (the last legacy
release, 0.1.11, remains published as a zip if a manual return to that build is ever needed). For a manual rollback of a Wails release, reinstall that release's zip (or use
`install.sh --version <x.y.z>` while that release's Wails manifest is published). Quitting the app
and copying `~/Library/Application Support/Duty Tracker/` is the manual backup; in WAL mode, quit
first so the `.db-wal` writes are flushed.

## Uninstall

Quit the app and remove the bundle. Remove the data directory only when the data should go too:

```bash
rm -rf ~/Applications/Duty\ Tracker.app
rm -rf ~/Library/Application\ Support/Duty\ Tracker   # optional: periods, incidents, settings
```

Deleting only the bundle keeps the data for a reinstall. Settings → Data resets the database to the
shipped seed and opens the first-run setup again. The database lives at
`~/Library/Application Support/Duty Tracker/duty-tracker.db`, the same location used before the
Wails port.

Windows and Linux builds are not released yet
([#514](https://github.com/marcelorodrigo/duty-tracker/issues/514),
[#515](https://github.com/marcelorodrigo/duty-tracker/issues/515)).

## Features

### Track on-call standby hours

Log each day you are on standby. The tracker applies the rule for that day:

- **Monday–Saturday (regular working day):** maximum 15 hours claimable per day
- **Monday–Saturday (non-working day):** up to 24 hours claimable
- **Sunday or public holiday:** up to 24 hours at the higher rate

### Track incident work (overtime)

When you are called to act on an incident, log when it started and stopped. The tracker:

- Rounds up to the nearest full hour (1 minute of work = 1 claimable hour; 1h15m = 2 claimable hours)
- Determines whether overtime applies (work outside your normal working hours)
- Calculates the allowance percentage for each time slot based on day and hour
- Splits entries when one incident spans several rate brackets (for example 21:00–23:00 on a Saturday)

### Handle edge cases correctly

- Days off are treated as regular working days: standby is capped at 15 hours, overtime does not
  apply, and time-for-time applies instead
- Part-time schedules are respected: non-working days follow the non-working-day rules
- Public holidays are flagged automatically so the correct rate applies
- Incidents worked entirely within normal hours are excluded from overtime claims

### Generate an HR submission report

At the end of the on-call period, open the Report segment for the entries to enter in MyHR. **Copy
for MyHR** copies the whole report as JSON to the clipboard, ready for a MyHR helper that pastes it;
**Enter in MyHR** walks through the entries one at a time:

- One entry per standby day, with its plan (`NL Allowances - Standby allowance`), option, date, and hours
- One entry per overtime block, with its plan (`NL Overtime Hours`), option, date, and hours
- Allowance percentage entries listed separately per time bracket, ready to enter under `Extra Hours #%` or `Hours overtime all #%`
- One fixed reminder that days off and part-time days are time-for-time, not overtime. The MyHR
  walk does not repeat it, so identify those days yourself

![The report segment: standby entries by day type and overtime lines by option](docs/images/report.png)

### See what the period earns

The Earnings segment prices each standby day and each incident with your hourly rate, and shows the
grand total (bruto) for the period.

![The earnings segment with priced standby days, incidents, and the grand total](docs/images/earnings.png)

### Preview the incident calendar feed

Settings → Calendar feed previews the events of an incident.io feed before anything is written. It
lists upcoming events and the past year. An event can be added as an incident whenever a current
on-call period exists (in progress or scheduled) and the event falls within that period; other
events are listed but cannot be added. The preview is read-only: nothing is written to the feed or
to an external calendar.

![The calendar feed preview listing upcoming and past events](docs/images/calendar-feed.png)

### Also built in

- First-run setup wizard, then Settings → Profile for the appearance preference, working days and
  hours, hourly rate, and standby percentages
- Editable allowance table in Settings → Allowance: 24 hourly slots for weekdays, Saturdays, and
  Sundays/holidays, plus the WCA reference link opened in the default browser
- Menu-bar extra showing the current status, with Open Duty Tracker, Log incident, Open report,
  Check for Updates…, and Quit
- Settings → Data for Reset this app; updates are checked from the App menu
- Native macOS About panel with the app name, icon and version from the bundle

## Compensation rules

| Situation | What to claim |
|---|---|
| On-call on a regular working day (Mon–Sat) | Up to 15 standby hours at the Mon–Sat rate |
| On-call on a non-working day (Mon–Sat) | Up to 24 standby hours at the Mon–Sat rate |
| On-call on a Sunday or public holiday | Up to 24 standby hours at the Sunday/holiday rate |
| Incident work outside normal hours | Overtime hours + applicable allowance percentage per time slot |
| Incident work inside normal hours | Not claimable |
| On-call or incident work on a day off | Not claimable as overtime; discuss time-for-time with your manager |
| Incident work when not on-call | Not claimable as overtime; time-for-time applies |

Duty Tracker does not submit anything to MyHR. The submission still needs manual entry and approval
from your Lead Engineering. The app makes sure you reach that step with accurate, complete data, so
the submission takes minutes instead of reconstructing a week of on-call from memory.

Everything is local: one SQLite file at `~/Library/Application Support/Duty Tracker/`, no server,
no account, no telemetry. The only network requests are the calendar-feed preview you ask for and
the signed update check when you choose **Check for Updates…**.

## Security and accepted deviations

- The renderer runs in WKWebView over `wails://` (production `wails://localhost`; development
  `wails://localhost:5173`) and reaches Go only through named operations exposed by generated Wails
  bindings; there is no Node access, no generic invoke and no remote content. CSP is delivered on
  every asset response; all five permission types are denied; external links open only through an
  `https`/`http`/`mailto` allowlist.
- **Threat-model note:** on Wails v3.1.x, same-frame navigation away from the `wails://` origin is
  not prevented or observed by the app. Containment relies on the CSP, on rendering only app-owned
  templates with no untrusted or remote content, and on routing every external open through
  `external:open` with its `https`/`http`/`mailto` allowlist.
- **Recorded deviations:** the traffic lights sit 1 pt right and 4 pt lower than the old window's
  position; there is no tray tooltip and the menu-bar icon starts at macOS's default position each
  launch; About is macOS's native standard panel fed from `Info.plist`; dialogs are capped at four
  buttons; the sidebar toggle sits below the 44 px title-bar drag band; WebKit denies geolocation,
  notifications and clipboard by default while `permissions.query` reports `prompt` and
  `Notification.permission` stays `default`.

`app/README.md` details the shell, hardening, updater and installer.

## Develop

Node 26 (see `.nvmrc`), pnpm, Go 1.26 and the pinned Wails v3 CLI. Everything happens inside
`app/`; there is no root `package.json` and nothing builds from the repo root.

```bash
cd app
pnpm --dir frontend install --frozen-lockfile
wails3 task dev                                 # window over wails://localhost:5173 with HMR
pnpm --dir frontend verify                      # the gate CI runs
wails3 package GOOS=darwin GOARCH=arm64         # macOS bundle in bin/Duty Tracker.app
node scripts/smoke-packaged.mjs --no-package    # bundle/codesign checks + in-app --smoke
```

`app/AGENTS.md` is the binding summary of the layout, layer rules, store invariants, bindings and
test wiring. [`app/README.md`](./app/README.md) is the long form: the domain core, calculations,
golden fixtures, IPC adapter, store, macOS shell, updater, installer, release pipeline and
verification by hand. `.github/workflows/release.yml` is the release pipeline; the updater's
private key is the `WAILS_UPDATER_PRIVATE_KEY` CI secret from a one-time
`wails3 updater genkey` keypair, whose public half is embedded in the app.

Feedback and bug reports are welcome in [GitHub
Issues](https://github.com/marcelorodrigo/duty-tracker/issues).

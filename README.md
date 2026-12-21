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
for MyHR** copies the whole report as JSON to the clipboard, ready for the
[MyHR browser extension](docs/myhr-extension.md); **Enter in MyHR** walks through the entries one at
a time:

- One entry per standby day, with its plan (`NL Allowances - Standby allowance`), option, date, and hours
- One entry per overtime block, with its plan (`NL Overtime Hours`), option, date, and hours
- Allowance percentage entries listed separately per time bracket, ready to enter under `Extra Hours #%` or `Hours overtime all #%`

![The report segment: standby entries by day type and overtime lines by option](docs/images/report.png)

### Fill MyHR from the browser

The MyHR browser extension for Chrome, Firefox and Safari takes the copied report and enters the rows
in MyHR's **Manage Personal Contributions** page. It never saves or submits: you review the rows and
submit them yourself. See [how to install and use the extension](docs/myhr-extension.md).

![The MyHR extension panel with imported standby and overtime rows](docs/images/myhr-extension.png)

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
  Check for Updates… (Restart & Apply Update… while an update is ready), and Quit
- Settings → Data for Reset this app; Settings → Updates for the current version, automatic updates,
  Check now, update status and release notes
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

Duty Tracker does not submit anything to MyHR. You enter the rows by hand or with the
[browser extension](docs/myhr-extension.md), submit them yourself, and your Lead Engineering approves
them. The app makes sure you reach that step with accurate, complete data, so the submission takes
minutes instead of reconstructing a week of on-call from memory.

Everything is local: one SQLite file at `~/Library/Application Support/Duty Tracker/`, no server,
no account, no telemetry. The only network requests are the calendar-feed preview and the signed
update check (on launch and hourly in packaged builds; switchable off in Settings → Updates, and
development builds never contact the endpoint).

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

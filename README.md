# Duty Tracker

> **Duty Tracker is a macOS desktop app.** Everything runs locally, in one window, on one SQLite file.

[![Quality Gate](https://sonarcloud.io/api/project_badges/measure?project=marcelorodrigo_dutytracker&metric=alert_status)](https://sonarcloud.io/summary/new_code?id=marcelorodrigo_dutytracker)
[![Coverage](https://sonarcloud.io/api/project_badges/measure?project=marcelorodrigo_dutytracker&metric=coverage)](https://sonarcloud.io/summary/new_code?id=marcelorodrigo_dutytracker)
[![Tech Debt](https://sonarcloud.io/api/project_badges/measure?project=marcelorodrigo_dutytracker&metric=sqale_index)](https://sonarcloud.io/summary/new_code?id=marcelorodrigo_dutytracker)

A local tool for engineers to track on-call shifts and incident work during their duty period, and
generate a ready-to-submit report for HR compensation registration.

---

## The Problem

After every on-call week, engineers on-call must manually submit their hours to **the HR system** to receive financial compensation. This involves:

- Logging each day you were on-call, with the correct number of hours and the right rate (weekday vs. Sunday/holiday)
- Logging each overtime hour worked during incidents, separately from the on-call allowance
- Applying the correct allowance percentage per time slot (which varies by day of week and time of day)
- Doing all of this with precision: mistakes mean under or over-reporting compensation

This is tedious, error-prone, and easy to forget details of after a busy on-call week.

---

## The Solution

Duty Tracker runs on your machine throughout your on-call period. You log shifts and incidents as they happen. When the period ends, you get a clear report that tells you exactly what to enter in the HR system: no guesswork, no retroactive reconstruction from memory.

Everything is local: one SQLite file under `~/Library/Application Support/Duty Tracker/`, no server, no account, no telemetry. The app's only network traffic is the one you ask for (a calendar feed preview) and its own update check — at launch and every 24 hours — which verifies the manifest's ed25519 signature before it swaps its own bundle.

---

## Features

### Track on-call standby hours

Log each day you are on standby. The tracker automatically applies the correct rules:

- **Monday–Saturday (regular working day):** maximum 15 hours claimable per day
- **Monday–Saturday (non-working day):** up to 24 hours claimable
- **Sunday or public holiday:** up to 24 hours at the higher rate

### Track incident work (overtime)

When you are called to act on an incident, log the time you started and stopped. The tracker:

- Rounds up to the nearest full hour (e.g. 1 minute of work = 1 claimable hour; 1h15m = 2 claimable hours)
- Determines whether overtime applies (work outside your normal working hours)
- Calculates the correct allowance percentage for each time slot based on day and hour
- Splits entries when a single incident spans multiple rate brackets (e.g. 21:00–23:00 on a Saturday)

### Handle edge cases correctly

- Days off are still treated as regular working days: standby is capped at 15 hours and overtime does not apply; time-for-time applies instead
- Part-time schedules are respected: non-working days follow the non-working-day rules
- Public holidays are flagged automatically so the correct rate is applied
- Incidents worked entirely within normal hours are excluded from overtime claims

### Generate an HR submission report

At the end of the on-call period, export a structured report that maps directly to what you need to enter in MyHR:

- One entry per standby day, with the plan (`NL Allowances - Standby allowance`), option, date, and hours
- One entry per overtime block, with the plan (`NL Overtime Hours`), option, date, and hours
- Allowance percentage entries listed separately per time bracket, ready to enter under `Extra Hours #%` or `Hours overtime all #%`
- Notes on any days where time-for-time should be discussed with your manager instead

---

## How It Fits Into the Process

This tool does **not** submit anything to the HR system on your behalf. The submission still requires manual entry and approval from your Lead Engineering. Duty Tracker's job is to make sure you arrive at that step with accurate, complete data: so the submission takes minutes instead of requiring you to reconstruct a week of on-call from memory.

---

## Install

macOS on Apple Silicon. One command, into `~/Applications`, no administrator prompt:

```bash
curl -fsSL https://github.com/marcelorodrigo/duty-tracker/releases/latest/download/install.sh | sh
```

The same command is the way back if the app reports a failed update: it replaces the installed copy
and keeps your data. Pass options after `sh -s --` — `sh -s -- --help` lists them all: `--version
0.1.8` installs that release instead of the latest (the way back to a known-good copy), and
`--no-launch` installs without opening the app. To uninstall, delete `~/Applications/Duty Tracker.app` — and
`~/Library/Application Support/Duty Tracker` too, only if the data should go with it.

Windows and Linux builds are not released yet (#514, #515).

## Develop

Node 26 (the root `.nvmrc`) and pnpm 12.28.0. Everything happens inside `app/`; there is no root
`package.json` and nothing builds from the repo root.

```bash
cd app
pnpm install    # also fetches the Electron binary
pnpm dev        # window over app:// with HMR
pnpm verify     # the gate CI runs; `app/AGENTS.md` lists the steps
```

`app/AGENTS.md` is the binding summary of the layout, the layer rules and the test wiring;
[`app/README.md`](./app/README.md) is the long form — the domain core, the calculations, the golden
fixtures, and how to verify the app by hand. `pnpm verify` is what a commit has to leave green, and
`pnpm package` (macOS) produces the bundle `pnpm test:e2e` drives.

## Release

`docs/releases/README.md` is the checklist. Releases are cut by release-please: merging its standing
release PR creates the `v*` tag and a draft release, and the tag-triggered `app-release.yml` packages,
signs and publishes that draft as `latest`. `app/package.json`'s version has to equal the tag. A
published tag is immutable — a correction is a new tag or an edited release body, never a re-pointed
tag.

`fixtures/` is read by the app's tests, so it lives at the repo root rather than inside `app/`;
`doc/` is the compensation rules, which bind the code.


---

## Compensation rules (summary)

| Situation | What to claim |
|---|---|
| On-call on a regular working day (Mon–Sat) | Up to 15 standby hours at the Mon–Sat rate |
| On-call on a non-working day (Mon–Sat) | Up to 24 standby hours at the Mon–Sat rate |
| On-call on a Sunday or public holiday | Up to 24 standby hours at the Sunday/holiday rate |
| Incident work outside normal hours | Overtime hours + applicable allowance percentage per time slot |
| Incident work inside normal hours | Not claimable |
| On-call or incident work on a day off | Not claimable as overtime; discuss time-for-time with your manager |
| Incident work when not on-call | Not claimable as overtime; time-for-time applies |

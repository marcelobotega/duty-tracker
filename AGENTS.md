# Duty Tracker — repository

One application: a local macOS Electron app for tracking on-call shifts, incidents and the MyHR
compensation report. Everything runs on the user's machine over one SQLite file. There is no server,
no account and no telemetry; the only network traffic is the calendar-feed preview the user asks for
and the signed update check.

[`app/AGENTS.md`](app/AGENTS.md) is binding for work inside `app/`: commands, layer rules, the
store's text-only values, the renderer's data flow and the test wiring. Read it before touching the
app. `app/README.md` is the long form: domain core, calculations, IPC spine, store, renderer,
packaging, updater.

## Layout

- `app/` — the Electron app (Electron 45, Vue 3, electron-vite, Vitest, Node 26 from the root
  `.nvmrc`, pnpm 12.28.0). The only place a build runs; there is no root `package.json`.
- `fixtures/` — artefacts that outlive a build. `fixtures/golden/` holds the golden fixtures the
  app's golden suite replays, so they live at the repo root and CI is path-filtered on `fixtures/**`.
- `.agents/skills/` — vendored agent skills (`tailwindcss`, `vitest`, `vue-best-practices`,
  `ui-sdk`), pinned by `skills-lock.json`. They apply to the renderer.
- `extension/`: a zero-build Manifest V3 WebExtension for MyHR that runs in Chrome/Chromium,
  Firefox 128+ and Safari 18+ on macOS. It has no server and makes no HTTP requests; it pastes the
  report JSON copied by the app's `Copy for MyHR`. Tested by `./extension/test.sh`; the live browser
  suite is `extension/e2e/myhr-e2e.js`. Firefox loads it unpacked through `about:debugging` or as a
  signed unlisted `.xpi`; Safari needs the wrapper app that `extension/safari/build.sh` generates
  with Apple's `safari-web-extension-converter` (full Xcode required). See `extension/README.md`.
- `.github/` — CI, release and PR-title workflows.

Always `cd app` first. Nothing builds from the repo root.

## Commands

```bash
cd app
pnpm install     # also fetches the Electron binary
pnpm dev         # window over app:// with HMR
pnpm verify      # the gate CI runs: lint → typecheck → arch → test:coverage → sonar:report → build
pnpm test:e2e    # Playwright against the packaged bundle; needs macOS and `pnpm package`
```

`app/AGENTS.md` explains the individual scripts and why `verify` runs in that order. A local green
`pnpm verify` and a green CI `check` job mean the same thing.

## CI and commits

- `master` is the integration branch and is protected: every change arrives as a pull request with
  CI green. Branch from `origin/master` before the first edit.
- `.github/workflows/ci.yml`: `check` runs `pnpm install --frozen-lockfile` → `pnpm verify` on
  `ubuntu-26.04`, then a SonarCloud scan; `e2e` runs `pnpm package` → `pnpm test:e2e` on macOS.
  It is path-filtered on `app/**`, `fixtures/**` and the workflow itself. The fixtures path is
  there because the golden suite reads them.
- `.github/workflows/release.yml`: on a push to `master`, release-please maintains the standing
  release PR in manifest mode (`release-please-config.json`, version in
  `.release-please-manifest.json`). Merging it bumps `app/package.json`, writes `app/CHANGELOG.md`
  and creates a `v*` tag plus a **draft** release. The tag-triggered `publish` job builds, ad-hoc
  signs, smoke-tests, signs `latest.json`, uploads the zip, manifest and `install.sh`, then publishes
  the draft as `latest`. The tag must equal `app/package.json`'s version. A published tag is
  immutable: correct it with a new tag or an edited release body, never a re-pointed tag.
- `.github/workflows/conventional-commits.yml`: validates the **pull request title** and nothing
  else. The squash merge makes that title the single commit `master` receives, and release-please
  reads it to cut the next version. `feat` and `fix` are always allowed; the job's `types` list names
  every other type the repo writes, so a new type needs a line there.
- Commit messages follow Conventional Commits (`feat(app):`, `fix(app):`, `chore(deps):`). There is
  no pre-commit hook; `pnpm verify` is the gate.
- Wait for CI rather than polling: `gh pr checks <n> --watch --interval 30`. If no run appears, check
  GitHub's status before retrying; re-fire with `gh pr close <n> && gh pr reopen <n>` rather than an
  empty commit. Read the PR's SonarCloud analysis after pushing an `app/` change — CI's scan is green
  with issues still open.

Code-level standards (test placement, exact-decimal arithmetic, what a document may claim, comment
discipline) are in `app/AGENTS.md` and `app/README.md`; mechanical rules live in the linters and
`pnpm arch`, and the check wins over prose.

## Agent skills

### Issue tracker

Issues live in this repo's GitHub Issues (`marcelorodrigo/duty-tracker`), driven by the `gh` CLI. See
`docs/agents/issue-tracker.md`.

### Triage labels

Five canonical roles (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`),
label strings equal to the role names; `bug`/`enhancement` are the category roles. See
`docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` and `docs/adr/` at the repo root (created lazily), with `app/README.md`
and `app/AGENTS.md` as the current domain reading. See `docs/agents/domain.md`.

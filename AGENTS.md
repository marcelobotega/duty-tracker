# Duty Tracker — repository

One application: a local macOS desktop app built with Wails v3, Go and Vue for tracking on-call
shifts, incidents and the MyHR compensation report. Everything runs on the user's machine over one
SQLite file. There is no server, no account and no telemetry; the only network traffic is the
calendar-feed preview and the signed update check.

[`app/AGENTS.md`](app/AGENTS.md) is binding for work inside `app/`: commands, layer and
architecture rules, the store's text-only values, bindings/adapter data flow, shell behaviour and
the test wiring. Read it before touching the app. `app/README.md` is the long form: domain core,
calculations, IPC and generated bindings, store, macOS shell, updater/installer, release pipeline
and how to verify the app.

## Layout

- `app/` — the Wails v3 application (Wails 3.1.x, Go 1.26, Vue 3, Tailwind v4, Node 26 from the
  root `.nvmrc`, pnpm 12.29). The Go module is
  `github.com/marcelorodrigo/duty-tracker/app`, with the composition root `app/main.go`, Go
  packages under `app/internal/{contract,domain,usecase,store,gateway,ipc,updater}` and the Wails
  shell in `app/internal/desktop`. The renderer and its Node manifest live in `app/frontend/`;
  Wails build assets and Taskfiles live in `app/build/` and `app/Taskfile.yml`. The only place a
  build runs; there is no root `package.json`.
- `fixtures/` — artefacts that outlive a build. `fixtures/golden/` holds the golden fixtures the
  Go golden replay in `app/golden/` reads, so they live at the repo root and CI is path-filtered on
  `fixtures/**`.
- `.agents/skills/` — vendored agent skills (`tailwindcss`, `vitest`, `vue-best-practices`,
  `ui-sdk`), pinned by `skills-lock.json`. They apply to the renderer.
- `extension/` — a zero-build Manifest V3 WebExtension for MyHR that runs in Chrome/Chromium,
  Firefox 128+ and Safari 18+ on macOS, with no server and no HTTP requests: it pastes the report
  JSON copied by the app's `Copy for MyHR`. Tested with `./extension/test.sh` from the repository
  root; a valid relative or absolute path works from any other directory (`../extension/test.sh`
  from `app/`). The live browser suite is `extension/e2e/myhr-e2e.js`. Firefox loads it from
  `about:debugging` or as a signed unlisted `.xpi`; Safari needs the wrapper app that
  `extension/safari/build.sh` generates with Apple's `safari-web-extension-converter` (full Xcode
  required). See `extension/README.md`.
- `.github/` — CI (`check` on Ubuntu, macOS `e2e` package/smoke), release and PR-title workflows.

Always `cd app` first for app commands; nothing in `app/` builds from the repo root. Prerequisites on macOS: Go 1.26, Node 26,
pnpm, and the Wails CLI pinned to `v3.1.0` (`go install
github.com/wailsapp/wails/v3/cmd/wails3@v3.1.0`). On Linux, `check` also installs GTK4/WebKitGTK 6
and X11/Wayland development packages; `golangci-lint` is needed for the full gate.

## Commands

```bash
cd app
pnpm --dir frontend install --frozen-lockfile   # Node deps
wails3 task dev                                 # window over wails://localhost:5173 with HMR
pnpm --dir frontend verify                      # the gate CI's check job runs
wails3 package GOOS=darwin GOARCH=arm64         # macOS: ad-hoc signed bin/Duty Tracker.app
node scripts/smoke-packaged.mjs                 # package + codesign/bundle checks + --smoke
node scripts/smoke-packaged.mjs --no-package    # checks + smoke on an existing bundle
node scripts/wails-bindings.mjs                 # regenerate git-ignored frontend/bindings
node scripts/wails-bindings.mjs --check         # fail when bindings are stale or missing
```

`pnpm --dir frontend verify` runs `gofmt`, `go vet`, `golangci-lint`, ESLint, bindings
regeneration/freshness, TypeScript typecheck, dependency-cruiser and the Go architecture test,
`go test -race` with coverage, the happy-dom and browser-mode Vitest suites, Sonar reports,
renderer build and `go build ./...`. A local green pass and a green CI `check` job mean the same
thing. The generated Wails bindings in `frontend/bindings/` are git-ignored and rebuilt before
dev, typecheck, build, verify and CI.

## CI and commits

- `master` is the integration branch and is protected: every change arrives as a pull request with
  CI green. Branch from `origin/master` before the first edit.
- `.github/workflows/ci.yml`: `check` runs on `ubuntu-26.04`: installs Node/pnpm, Playwright
  Chromium, Go and the Wails CLI pinned from `app/go.mod`, installs GTK/WebKit build dependencies,
  then runs `pnpm verify` in `app/frontend` and a SonarCloud scan. `e2e` runs on macOS: installs
  Go/pnpm, runs `wails3 package GOOS=darwin GOARCH=arm64`, verifies the ad-hoc signature (bundle id
  `com.marcelorodrigo.dutytracker`, no hardened runtime) with `codesign --verify --deep --strict`,
  then runs `node scripts/smoke-packaged.mjs --no-package`. Both are path-filtered on `app/**`,
  `fixtures/**` and the workflow itself.
- `.github/workflows/release.yml`: on a push to `master`, release-please maintains the standing
  release PR in manifest mode (`release-please-config.json`, version in
  `.release-please-manifest.json` for `app/frontend`). Merging it bumps
  `app/frontend/package.json`, writes `app/frontend/CHANGELOG.md` and creates a `v*` tag plus a
  **draft** release. The tag-triggered `publish` job runs on macOS: checks the tag equals
  `app/frontend/package.json`'s version and that `WAILS_UPDATER_PRIVATE_KEY` is set, packages the
  app with the version synced into `Info.plist` and stamped into the Go binary (`AppVersion`),
  verifies ad-hoc signing/no hardened runtime, zips the single `.app` with
  `ditto -c -k --keepParent --norsrc --noextattr`, smoke-tests, generates/signs the pure Wails
  Update Manifest (`latest.json`), patches explicit `platform`/`arch` fields with
  `scripts/wails-manifest-platform.mjs` and verifies it with `wails3 updater verify`, checks the
  manifest endpoint's `?platform=darwin&arch=arm64&version=…` query parameters before publishing
  (falling back to the static `updates` branch manifest, overridable with repository variable
  `WAILS_STATIC_MANIFEST_URL`), uploads the zip, manifest and `scripts/install.sh`, then publishes
  the draft as `latest` and the signed manifest to the `updates` branch. No DMG is published. A published tag
  is immutable: correct it with a new tag or an edited release body, never a re-pointed tag.
- `.github/workflows/conventional-commits.yml`: validates the **pull request title** and nothing
  else. The squash merge makes that title the single commit `master` receives, and release-please
  reads it to cut the next version. `feat` and `fix` are always allowed; the job's `types` list
  names every other type the repo writes, so a new type needs a line there.
- Commit messages follow Conventional Commits (`feat(app):`, `fix(app):`, `chore(deps):`). There is
  no pre-commit hook; `pnpm --dir frontend verify` from `app/` is the gate.
- Wait for CI rather than polling: `gh pr checks <n> --watch --interval 30`. If no run appears,
  check GitHub's status before retrying; re-fire with `gh pr close <n> && gh pr reopen <n>` rather
  than an empty commit. Read the PR's SonarCloud analysis after pushing an `app/` change — CI's
  scan is green with issues still open.

Code-level standards (test placement, exact-decimal arithmetic, what a document may claim, comment
discipline) are in `app/AGENTS.md` and `app/README.md`; mechanical rules live in the linters,
`.golangci.yml`, `internal/arch` and `depcruise`, and the check wins over prose.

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

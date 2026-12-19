# app (Wails)

The macOS desktop app: Wails v3 (3.1.x), Go 1.26 (module
`github.com/marcelorodrigo/duty-tracker/app`), Vue 3 + Tailwind v4 in `frontend/`, Node 26 (root
`.nvmrc`) and pnpm 12.29, and one local SQLite file. This file is the binding summary.
`app/README.md` is the long form; reach it by branch:

- a calculation, money, hours, time, golden fixture → README § *The domain core*, § *The
  calculations*, § *The golden fixtures*;
- a new operation, binding or wire field → § *The IPC spine and bindings*;
- the store, migrations, backup or reset → § *The store*;
- the window, chrome, tray, menu, dialogs or theme → § *macOS shell*;
- packaging, updating, release or migration → § *The self-updater, release pipeline and installer*;
- checking the real app by hand → § *Verifying the app by hand*.

## Layout

```
app/
├── main.go                 # composition root: store, use cases, IPC services, shell, updater
├── go.mod / go.sum         # Go module and pinned Wails v3 version
├── internal/
│   ├── contract/           # leaf wire structs, ERROR_CODES, FieldIssue, AppCommandPayload
│   ├── domain/             # rules, AppError, money/date/time values, Clock (stdlib + decimal)
│   ├── usecase/            # orchestration; imports domain + contract only; declares ports
│   ├── store/              # only importer of modernc.org/sqlite; migrations, backup, reset
│   ├── gateway/            # calendar-feed HTTP fetch; imports domain + contract
│   ├── ipc/                # Wails services: validate input, run use case, map errors
│   ├── updater/            # pure manifest endpoint/state policy and embedded public key
│   ├── desktop/            # Wails shell: window, theme, menu, tray, dialogs, hardening, smoke
│   └── arch/               # Go architecture gate over `go list -json ./...`
├── golden/                 # Go golden replay over the repo-root fixtures/golden/
├── build/                  # Wails build assets: config.yml, Info*.plist, appicon.png, Taskfiles
├── frontend/               # self-contained Node/Vue/Vite project
│   ├── src/                # renderer (App.vue, api, bridge, contract, queries, composables, ...)
│   ├── test/               # renderer (happy-dom), browser (real Chromium), fixtures
│   ├── bindings/           # generated Wails bindings, git-ignored, regenerated before use
│   ├── dist/               # Vite build output embedded by main.go
│   └── package.json        # the sole version source
├── scripts/                # verify.mjs, wails-bindings.mjs, wails-sync-version.mjs,
│                           #   smoke-packaged.mjs, sonar-test-execution.mjs, install.sh,
│                           #   generate-money-vectors.mjs
└── Taskfile.yml            # Wails task runner (`wails3 task ...`)
```

The repo-root `fixtures/golden/` stays at the root because it outlives a build. `.github/` holds
CI, release and PR-title workflows.

## Commands

Run from `app/`. Requires Go 1.26, Node 26, pnpm, and the pinned Wails CLI
(`go install github.com/wailsapp/wails/v3/cmd/wails3@v3.1.0`); `golangci-lint` is needed for the
full gate, and Playwright Chromium for the browser-mode project.

```bash
pnpm --dir frontend install --frozen-lockfile   # Node deps, including @wailsio/runtime
wails3 task dev                                 # dev window over wails://localhost:5173 with HMR
pnpm --dir frontend verify                      # the one gate: see below
wails3 package GOOS=darwin GOARCH=arm64         # macOS: ad-hoc signed bin/Duty Tracker.app
node scripts/smoke-packaged.mjs                 # package (unless --no-package), verify, smoke
node scripts/wails-bindings.mjs                 # regenerate git-ignored frontend/bindings
node scripts/wails-bindings.mjs --check         # fail when bindings are stale or missing
node --test scripts/install-sh.test.mjs         # installer tests against a Wails manifest fixture
sh scripts/install.sh --help                    # installer options
```

`wails3 task dev` runs `wails3 dev -config ./build/config.yml -port 5173`. The dev server is pinned
to 5173 with `strictPort` and HMR connects directly to `ws://localhost:5173`; the page origin is
`wails://localhost:5173` in development and `wails://localhost` in production.

`pnpm --dir frontend verify` is the same gate CI's `check` job runs: `gofmt` check, `go vet ./...`,
`golangci-lint run`, ESLint, bindings regeneration + freshness diff, `pnpm typecheck`, `depcruise`,
Go architecture test, `node --test scripts/install-sh.test.mjs`, `go test -race
-covermode=atomic -coverprofile=coverage.out -json ./...`, Vitest happy-dom + browser-mode with
coverage, Sonar test/coverage reports, renderer `vite build` and `go build ./...`.

`node scripts/wails-sync-version.mjs` syncs `frontend/package.json`'s version into
`build/config.yml` and both `Info*.plist` files; `node scripts/wails-sync-version.mjs --print` feeds
the same version into the packaged binary's `-ldflags -X` `desktop.AppVersion` (direct `go build`
keeps the `0.0.0-dev` fallback).

Targeted checks while working:

```bash
go test ./...                                   # Go packages (pure packages need no Wails/GTK)
go test -race ./...                             # race gate (used by verify)
go vet ./... && golangci-lint run               # Go static checks
gofmt -l main.go main_test.go internal golden   # must print nothing
go test ./internal/arch                         # Go import-graph rules
pnpm --dir frontend lint                        # ESLint, including no Node in the renderer
pnpm --dir frontend typecheck                   # tsc node + vue-tsc web/test (runs bindings)
pnpm --dir frontend arch                        # dependency-cruiser rules
pnpm --dir frontend test:renderer               # happy-dom suites
pnpm --dir frontend test:browser                # real Chromium suites
pnpm --dir frontend test:coverage               # all Vitest projects with coverage
pnpm --dir frontend sonar:report                # Sonar XML/lcov report writers
```

`wails3 task package` and `node scripts/smoke-packaged.mjs` need macOS. The smoke script runs
`wails3 package GOOS=darwin GOARCH=arm64`, asserts the bundle metadata (`Duty Tracker`,
`com.marcelorodrigo.dutytracker`, version from `frontend/package.json`, macOS 12.0) and ad-hoc
signature without hardened runtime, then runs the packaged app with `--smoke` on a fresh profile
and on a v3 copy of the pre-existing database (checking its migrations to the current schema
version and the `.v3.bak` backup). Every failure exits non-zero. `node scripts/generate-money-vectors.mjs`
regenerates the Go characterisation vectors from the decimal.js rules; regenerate only when the money rules
themselves are intentionally changed.

## Layers and the Go architecture gate

- `internal/contract` is a leaf: stdlib only; wire/response structs, `ErrorCode`/`ErrorCodes`,
  `FieldIssue`, and `AppCommandPayload`.
- `internal/domain` is a leaf: stdlib + `github.com/shopspring/decimal` only; rules, `AppError` and
  refusal constructors, money/date/time value types, `Clock`.
- `internal/usecase` imports `domain` and `contract` only and declares its own consumer-side ports.
- `internal/store` is the only importer of `modernc.org/sqlite`; implements store ports, returns
  rows as strings, owns migrations/backup/`resetToSeed`.
- `internal/gateway` and `internal/ipc` follow the import graph in `.golangci.yml`: gateway imports
  domain + contract; ipc imports usecase + domain + contract.
- `internal/updater` is pure policy/manifest/state logic and imports neither Wails nor SQLite.
- The shell (`main.go` plus `internal/desktop`) is the only importer of
  `github.com/wailsapp/wails/v3/pkg/application`; it owns the window, theme, tray, menu, dialogs,
  asset hardening, external opener and updater adapter.

`.golangci.yml` depguard rules and `internal/arch` both enforce the graph; the arch test walks
`go list -json ./...` and proves every forbidden edge fails and allowed edges pass. Do not bypass
either gate.

## Store invariants

- One SQLite file at `~/Library/Application Support/Duty Tracker/duty-tracker.db` (the Go app
  appends `Duty Tracker` to the framework data-home path). The callers never touch the driver.
- `modernc.org/sqlite` behind the one-file `Database` seam (`internal/store/database.go`), using
  `database/sql` with `SetMaxOpenConns(1)`; WAL and foreign keys are set in the DSN
  (`_pragma=journal_mode(WAL)&_pragma=foreign_keys(1)`) so every connection gets them.
- Every stored value is `TEXT`: exact decimals at their stored scale, `HH:MM:SS` times,
  `YYYY-MM-DD` dates, `YYYY-MM-DDTHH:MM` Amsterdam wall-clock timestamps. No `REAL` and no SQL
  clock defaults.
- The four migration SQL files (`001-schema.sql` … `004-setup.sql`) are embedded unchanged and
  tracked by `PRAGMA user_version`. All pending migrations run in one transaction; a newer file is
  refused rather than opened. Before migrating (except at version 0) the runner runs
  `PRAGMA wal_checkpoint(TRUNCATE)` (aborting on a busy checkpoint) and copies the file to
  `<file>.v<version>.bak`.
- `state.resetToSeed()` clears every table found in `sqlite_master` and rewrites the seed's five
  tables in one transaction, including the setup/theme settings. Repositories return string rows;
  domain value types do the conversion. Repositories never decide money/date semantics.

## Bindings, IPC and the renderer adapter

Go is the single wire contract. `internal/contract` structs plus the exported service method
signatures in `internal/ipc`/`internal/desktop` are the source; `wails3 generate bindings -ts -i`
writes the git-ignored `frontend/bindings/`. Bindings are regenerated before every dev run,
typecheck, build, verify and CI, and `node scripts/wails-bindings.mjs --check` fails if
`frontend/bindings` is stale or missing. There is no Zod wire schema, no hand-written contract
mirror and no renderer preflight validation.

- One Wails service method per operation (nested name `namespace.method`, e.g. `profile:get`).
  `internal/ipc` validates request shapes, dispatches to a use case, preserves domain `AppError`
  codes, maps validation to `VALIDATION_FAILED` with field `FieldIssue`s, and maps anything
  unexpected to `INTERNAL` without leaking its message. `ipc.MarshalError` serialises
  `{code, message, details}` into `ServiceOptions.MarshalError`.
- The renderer bridge lives in `frontend/src/bridge/` (installed by `main.ts` before Vue mounts).
  `operations.ts` has one exhaustive table mapping every operation name
  in `operationNames.ts` to its generated binding function; `index.ts` builds and deep-freezes
  `window.api` with the same namespace/method shape (`profile.get`, `onCallPeriods.list`, …) and
  `commands.on`. There is no generic `invoke`.
- On success the adapter returns `{ ok: true, data }`; on rejection it decodes the error `cause`
  (the `{code,message,details}` object or an array of them) into `{ ok: false, error }` when the
  code is in the renderer `ERROR_CODES` and details are valid; an absent/unrecognised cause logs
  and answers `INTERNAL` without leaking the raw error.
- `app:command` is one Go typed event (`contract.AppCommandPayload`) registered in `main.go`'s
  `init()` with `application.RegisterEvent`, next to the scanned services. The Vite plugin
  (`wails('./bindings')`) generates the event constant and typed `Events.On`; the adapter
  subscribes at module load and exposes `window.api.commands.on`. No startup command replay or
  ready handshake exists; startup state is read through operations.
- `sidebar:set` trusts only the main window: the shell resolves the calling window from
  `ctx.Value(application.WindowKey)` and requires the main window name `main` plus matching ID.
  Other senders are ignored. The window is created with `Name: "main"`.

## Shell, hardening and updater

- Window: Wails `MacTitleBarHiddenInset` with `InvisibleTitleBarHeight: 44`, min 960×640, hidden
  until the web view finishes loading; full-screen changes emit `window-state` and the state is
  resent after every reload. The 44 pt band is an empty drag region; `TitlebarHeight` in
  `internal/desktop/window.go` and `--titlebar-height` in `tokens.css` are parity-tested. Accepted
  deviation: Wails places the traffic lights 1 pt right and 4 pt lower than the old window did.
- Theme: `theme:get`/`theme:set` persist `system|light|dark`. A macOS-only cgo/AppKit bridge
  (`appearance_darwin.go`) sets `NSApp` appearance to Aqua/DarkAqua/nil; the window canvas colour
  resolves from the preference and tokens (`WindowCanvas`) and repaints on theme writes and OS
  theme changes. No window recreation.
- Tray: embedded alpha template icon with a badge variant swapped in while an update is ready, left
  click toggles the window, right click opens the status menu, 60 s Go ticker plus window-focus
  refresh, destroyed on quit, no-tray fallback quits on the last window close. Accepted deviations:
  no tray tooltip (Wails' `SetTooltip` is a no-op on macOS) and macOS's default menu-bar position
  each launch (no autosave API).
- Menu: App/File/Edit/View/Window/Help roles and accelerators in Wails syntax (`Ctrl+Cmd+S`),
  dynamic rebuild when sidebar state or update-ready state changes, native About panel fed by
  `Info.plist`, Help opens the repository through `external:open`; "Check for Updates…" runs the
  headless updater off the main thread and becomes "Restart & Apply Update…" while an update is
  ready. Debug Reload/Developer Tools appear only when unpackaged.
- Dialogs: `internal/desktop/dialogs.go` caps every dialog at four buttons (macOS limit), maps
  title/message and default/cancel explicitly, and uses a channel only where an answer is awaited.
  A store open/migrate failure creates no window and shows one default "Quit" error dialog after
  the application-finished-launching event, never synchronously during service startup.
- Hardening: CSP is delivered through `application.AssetOptions.Middleware` installed outermost
  (covers 200s, 404s, runtime assets and dev-proxy responses): production `wails://localhost`, dev
  `wails://localhost:5173` with `ws://localhost:5173` in `connect-src`; asset path containment and
  dev-proxy origin pinning are Go ports with table tests. All five Wails permission types are
  denied in the main window; production `Info.plist` carries no camera/microphone/location usage
  strings. External opens go through `external:open` gated by the `https`/`http`/`mailto`
  allowlist; `target="_blank"` is gone. Keep the threat-model note in mind: same-frame navigation
  away from `wails://` is not prevented or observed on Wails v3.1.x, so CSP + app-owned templates
  with no untrusted/remote content are the containment boundary.
- Updater: Wails `app.Updater` with `updater.WindowNone` (no framework window), the endpoint
  provider against the pure Wails Update Manifest (`raw.githubusercontent.com/marcelorodrigo/duty-tracker/updates/latest.json`
  in packaged builds, an offline provider in development/`--smoke` so those never hit the network),
  the embedded PKIX PEM public key `internal/updater/updater.pub.pem` and fail-closed verification
  (SHA-512 digest + Ed25519ph signature over the digest). `internal/desktop/updates.go` owns the
  schedule: one launch check after first-run setup completes, then hourly while the app runs, plus
  the persisted `automatic_updates` switch (default on, `app_setting`) and the typed `app:update`
  status event (`contract.UpdateStatus`); `updates:status`, `updates:check`, `updates:apply` and
  `updates:setAutomatic` are the IPC operations. The tray/menu row and template icon follow the
  ready state; the renderer shows the Updates pane, one persistent update-ready banner above the
  routed screen and the yellow attention dots. No install on quit and no persisted skip. First Wails launch removes only the
  obsolete cache subtree `~/Library/Caches/com.marcelorodrigo.dutytracker/updater/`; WKWebView
  caches and the database are untouched. `AppVersion` is injected from `frontend/package.json` at
  package time (fallback `0.0.0-dev` in direct builds). The release job generates the manifest
  with the tag's release body as `notes` (GitHub-generated notes fallback for a hand-cut tag),
  the archive name's `darwin`/`arm64` tokens let the CLI infer `platform`/`arch`, it signs
  with `WAILS_UPDATER_PRIVATE_KEY` (private half of a keypair made once with
  `wails3 updater genkey`), verifies with `wails3 updater verify`, and checks that the static
  manifest endpoint preserves `?platform=darwin&arch=arm64&version=…` (the `updates` branch
  manifest, overridable with repository variable `WAILS_STATIC_MANIFEST_URL`). `install.sh`
  selects the first `darwin`/`arm64` entry in
  `artifacts[]` (`url`, `size`, `digestAlgo: sha512`, base64 SHA-512 `digest`), verifies size and
digest before unpacking, and replaces the app in place; `scripts/install-sh.test.mjs` covers it.

## Tests and fixtures

- Colocated Go tests under `internal/` port the domain, use case, store, gateway, IPC and shell
  behaviour. Storage tests open real `.db` files in `t.TempDir()`. `internal/arch` proves the
  layering rules. `internal/desktop` covers window/chrome, theme/canvas, menu, tray, dialogs,
  hardening, updater config and startup ordering. `scripts/install-sh.test.mjs` runs the installer
  against a Wails manifest fixture with stubbed macOS tools (refusals, digest/size checks,
  darwin/arm64 selection, in-place replacement).
- `app/golden/` replays every file in the repo-root `fixtures/golden/` through the real store,
  use cases and IPC handlers under the fixture clock, with the completeness rule (every fixture
  appears in a case table). CI is path-filtered on `fixtures/**` because of it.
- Renderer suites under `frontend/test/renderer/` use happy-dom and the bridge stub; browser-mode
  suites under `frontend/test/browser/` mount the real renderer in Chromium for native Popover,
  Escape/toggle and hash-history navigation. `test/fixtures/` holds inputs, not test code.
- The packaged `--smoke` flag drives the real window/WKWebView through the bridge: wizard → period
  → incident → earnings total `263.64` → report walk step, and exits non-zero on failure. The
  macOS `e2e` CI job and the release job run `node scripts/smoke-packaged.mjs --no-package` after
  packaging and codesign checks.

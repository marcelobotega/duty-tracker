# app (Electron)

The desktop app: Electron 45, Vue 3, electron-vite, Node 26 (root `.nvmrc`), pnpm 12.28.0. This file
is the binding summary. `app/README.md` is the long form; reach it by branch:

- a calculation, money, hours, time → README § *The domain core*, § *The calculations*, § *The golden
  fixtures*;
- a new IPC operation or channel → § *The IPC spine*;
- checking the real window by hand → § *Verifying the app by hand* (a launch from an agent's shell can
  stall; launch from Terminal.app or drive the debug port).

## Commands

Run from `app/`.

```bash
pnpm install     # also fetches the Electron binary; needed before typecheck
pnpm dev         # window over app:// with HMR, dev server pinned to :5173
pnpm verify      # the gate: lint → typecheck → arch → test:coverage → sonar:report → build
pnpm test        # all Vitest projects, watch; `--run` for one pass
pnpm package     # dist/DutyTracker-<version>-arm64.zip; macOS host only
pnpm test:e2e    # Playwright against the packaged bundle; needs `pnpm package` and macOS
```

`pnpm verify` is exactly what CI's `check` job runs, so a local pass is a green build. Its coverage
step also writes `coverage/lcov.info` and `coverage/sonar-test-execution.xml`, which the SonarCloud
scan reads (`sonar-project.properties`). `pnpm test:e2e` is deliberately outside `verify`: it needs a
packaged, ad-hoc-signed bundle on a macOS host.

## Layers

- `src/{contract,main,preload,renderer}`. `src/main/index.ts` only calls `start()`.
- `.dependency-cruiser.cjs` enforces five rules and `pnpm arch` fails on a violation:
  `domain`/`usecase` import neither `store`, `platform` nor Electron (subpaths included); only
  `store` imports `node:sqlite`; only `platform` imports `electron` (the preload is the other
  Electron touchpoint); `contract` imports neither Electron nor a Node core module.
  `test/main/architecture.test.ts` proves each rule bites.
- `src/contract/` is the only language main, preload and renderer share: one entry per operation in
  `operations.ts`, the channel list in `names.ts`, schemas in the sibling files. The preload builds one
  frozen method per declared name (`profile:get` → `window.api.profile.get()`) and exposes no generic
  `invoke`. `src/main/ipc/` listens on exactly those channels, parses input and output, and turns
  every throw into `{ ok: true, data }` / `{ ok: false, error: { code, message, details? } }`.
  Adding an operation: schema in `contract/`, name in `names.ts`, handler in
  `main/ipc/handlers.ts`, use case under `main/usecase/`.
- `src/main/domain/` holds rules with no I/O. Only `domain/clock.ts` reads the clock; ESLint fails
  `new Date()`/`Date.now()` anywhere else in `src/`. The renderer asks through `clock:now`
  (`useNow`), never itself.
- Money uses `decimal.js` and never a float. Keep the order of operations in a calculation: a
  reordered expression is a different number at scale 4. Values compare by value, not spelling.
  Every domain refusal has one `ErrorCode`.

## The store

- One SQLite file, chosen by `platform/app.ts` (`userData/duty-tracker.db`), opened through
  `openStore({ file })`. `src/main/store/sqlite.ts` is the only importer of `node:sqlite`.
- Every stored value is `TEXT`: exact decimals at their stored scale (`'0.06700'`), times
  `'HH:MM:SS'`, dates `'YYYY-MM-DD'`, Amsterdam wall-clock timestamps `'YYYY-MM-DDTHH:MM'`. No `REAL`,
  no `datetime`, no `CURRENT_TIMESTAMP`. A stored timestamp keeps a sub-minute part when it has one.
- `WAL` and `foreign_keys = ON` are set on open. Migrations run in one transaction, backup first;
  a newer file is refused. `state.resetToSeed()` clears every table and rewrites the seed.
- Repositories return rows as strings; converting them to domain values is `domain/`'s job.

## The renderer

- Vue 3 with `<script setup>` and `vue-router` hash history (`createWebHashHistory`); the page
  origin is `app://bundle` in dev and production, so there is no server-side route fallback.
- Data flow is `queries/` → `composables/` → component. `queries/` holds
  `defineQueryOptions`/`defineMutation` and `keys.ts`; `composables/` wraps them with
  `data`/`pending`/`error`. A component never calls `useQuery`/`useMutation`.
- `api()` is the typed bridge client; `call()` in `api/index.ts` is the one place the envelope is
  unwrapped and `ok: false` becomes an `ApiError`. A failure naming fields (`VALIDATION_FAILED` or a
  refusal carrying `details`) goes to the form via `fieldErrors`/`rethrowFieldFailure`; every other
  failure is a toast in the mutation (`reportFailure`), and a landed write confirms with
  `reportSuccess`.
- Pinia Colada owns caches. A write reconciles its `QUERY_KEYS` entry through `reconcileWrite`
  (`utils/mutationGuard.ts`) so a stale write cannot overwrite a newer one. A paged list owned by
  `useInfiniteList` resets itself instead.
- `~/` is the only source alias (set in `electron.vite.config.mts`, `vitest.config.mts`,
  `tsconfig.web.json`). Do not add a second name for the same root.
- No auto-imports: import Vue APIs, the router, composables and components where used.
- An icon is a concept: `src/renderer/src/icons.ts` maps each name to a `@lucide/vue` glyph and
  `AppIcon` is the only place a glyph is drawn. ESLint admits `@lucide/vue` in `icons.ts` alone.
- The renderer is sandboxed: no `node:*`, no builtin, no `electron`, static or dynamic.
  `tsconfig.web.json` loads no Node types (`types: []`), and `eslint.config.mjs` is the second guard.
  `import fs` fails to typecheck; do not relax either.
- Tailwind compiles through its own Vite plugin (`tailwindcss()` in both configs); tokens and layer
  order live in `assets/css/`.
- ui-sdk components sit behind the `App*` wrappers in `components/`. Before using ui-sdk, follow the
  ui-sdk skill if installed and read `node_modules/@ui-sdk/vue/docs/llms.txt`; to build a new part,
  search `docs/core.md` by heading and read `docs/rendering.md` beside it.

## Window, protocol and packaging

- The renderer loads over a privileged `app://` scheme, never `file://`, in both modes. The protocol
  handler serves `out/renderer` (dev proxies Vite) and sets the CSP as a response header. Keep the
  dev server on the single pinned port: the page origin cannot infer it.
- `platform/window.ts` sets `contextIsolation`, `sandbox`, no `nodeIntegration`, and
  `titleBarOverlay` height from `contract/window.ts`. Security guards live in `security.ts`,
  `navigation-policy.ts`, `permissions.ts`.
- The macOS bundle is `electron-builder.json`: one `zip`, `arm64`, ad-hoc signed with hardened
  runtime **off**, entitlements in `build/entitlements.mac.plist`. No `.dmg`. Artefacts land in the
  git-ignored `dist/`.
- The updater verifies a signed `latest.json` (ed25519, public key compiled in), stages the bundle
  in the pending cache under `~/Library/Caches/com.marcelorodrigo.dutytracker/updater/`, and swaps it
  in after quit — a manual restart, or any quit while automatic updates are on. `pnpm updater:keygen`
  writes the pair; the private half is a CI secret and is not in the repository.
- Three TypeScript programs: `tsconfig.node.json` (main, preload, contract, node tests),
  `tsconfig.web.json` (renderer + contract, `types: []`), `tsconfig.test.json` (renderer tests, which
  need Node because Vitest is a Node tool).

## Tests

| Project | Location | Environment |
|---|---|---|
| `main` | `test/main/**/*.{test,spec}.ts` | node |
| `renderer` | `test/renderer/**/*.{test,spec}.ts` | happy-dom |
| `browser` | `test/browser/**/*.{test,spec}.ts` | real Chromium (Playwright) |

- Renderer suites mount with `test/renderer/support/app.ts` (Pinia + Pinia Colada) and answer the
  bridge through `support/mock-bridge.ts`. A suite that mounts `App` must answer `setup:status`; use
  the exported `SET_UP`. `Router.test.ts` visits every screen.
- Storage suites under `test/main/store/` open a real `.db` in a temporary directory
  (`temp-store.ts`): WAL, backups and reopen behavior do not exist in `:memory:`.
- `test/fixtures/` holds inputs, not test code. Wrong folder means the suite is not picked up.
- `test/main/golden/` is the one suite that reads outside `app/`: it replays
  `../fixtures/golden/` at the repo root through the real store, use cases and operations. The
  fixtures outlive this build, which is why they sit at the root and why CI is path-filtered on
  `fixtures/**`. Every golden file must appear in its case table.
- Browser suites mount the real renderer in Chromium with `test/browser/support/renderer.ts` and
  stub `window.api` through `support/mock-bridge.ts`; install Chromium once with
  `pnpm exec playwright install chromium`. `pnpm test:browser` runs only that project.
- `e2e/` is Playwright (not Vitest) and drives the packaged bundle; it is outside `pnpm verify`.

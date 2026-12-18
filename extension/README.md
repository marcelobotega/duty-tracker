# Duty Tracker - MyHR Chrome Extension

A lightweight, zero-build Manifest V3 Chrome extension for Oracle Fusion Cloud MyHR (`Manage Personal Contributions`).

## What it does (v1.0.0)

The panel mounts above MyHR's native `My Contributions` table and shows both sides of the job side by side (no tabs):

- **`1. Duty Tracker (Source to Import)`** - the hours you plan to add: **Duty Date**, **Day**, **Plan**, **Option**, **Hours**, totals, and per-row fill status. Filters: `All` / `Standby` / `Overtime` plus status pills `Pending`, `Added`, `Error` (which also counts `Unconfirmed` rows). `All` clears both filters.
- **`2. Currently in MyHR (Live Contributions)`** - a live read of MyHR's own table, with per-row **Edit** and **Delete** actions plus a `Show/Hide Processed` toggle. **Delete** waits until the row actually disappears from MyHR's table before reporting success, so a silent failure keeps the row, its cached date/hours, and surfaces an error instead of a ghost row.

Other behaviour:

- **Copy for MyHR -> Paste Clipboard** is the primary workflow: in the Duty Tracker desktop app open the period's Report segment, click **Copy for MyHR**, then click **Paste Clipboard** in the panel. **Paste JSON** loads the same report JSON from a textarea for older builds or hand-edited payloads.
- No local backend and no HTTP requests: the report travels on the clipboard, so the extension ships no background worker and keeps only the Oracle host permission.
- **Read hidden dates & hours** inspects rows you added manually in MyHR (ADF hides their date and hours behind the edit dialog) and fills in the real values.
- **Show original MyHR view** / **Back to Duty Tracker view** in the header swaps to MyHR's own table: the panel body collapses to the slim header bar so ADF can give the native table the full space, then swaps back.
- Shows `Show log` in the header, keeps the action buttons above the table, and sizes itself to the window (about 650-800px on a tall screen); each pane's table scrolls on its own with no clipped rows or buttons.
- To find that room the panel temporarily grows Oracle's fixed-height wrappers around the table region and restores them when you switch to the original MyHR view or collapse the panel.
- `Test 1 row` and `Fill selected -> MyHR` drive MyHR's `Manage Contributions` Oracle ADF dialog one row at a time, waiting for `AdfPage.PAGE.isSynchronizedWithServer()` between each step. **Stop** prevents any further row from starting: a row interrupted before the dialog **OK** is cancelled, its dialog closed (Delete's confirmation too), and returns to `Pending`. After **OK** the row is already staged, so confirmation runs to completion; if that confirmation cannot verify the new row, the row is marked `Unconfirmed` instead of being retried, and you must check MyHR before filling it again. Re-importing the same report keeps that contribution `Unconfirmed` rather than turning it back into Pending work; after you check MyHR, `Mark checked` releases the row deliberately. An imported option that MyHR does not offer fails the fill before **OK** instead of falling back to base overtime.
- **Never** clicks **Save**, **Continue**, or **Submit** automatically, so you always review before submitting.

## Install (Load Unpacked)

1. Open `chrome://extensions` in Chrome.
2. Enable **Developer mode** (top right).
3. Click **Load unpacked** and select this `extension/` directory.

## Usage & Safe Testing

1. In the Duty Tracker desktop app, open the period's **Report** segment and click **Copy for MyHR**. The report JSON is now on your clipboard.
2. Open MyHR -> **Manage Personal Contributions** (reload the tab if it was already open).
3. Click **Paste Clipboard** in pane 1 (or **Paste JSON** and paste the report JSON into the textarea).
4. Click **Test 1 row** first to verify the dialog automation fills Plan, Option, Date, and Hours properly.
5. Click **Fill selected -> MyHR** to add the rest.
6. Check pane 2 (use **Read hidden dates & hours** if you added rows by hand), then click **Continue** -> **Submit** in MyHR yourself, or **Cancel** to discard test rows.

## Testing

Zero-dependency unit suite, an ESLint pass and a Playwright browser smoke plus an OpenCode `browse` E2E suite. The shipped extension still has no build step and no runtime dependencies; `package.json` holds dev-only tooling.

```bash
./extension/test.sh
pnpm --dir extension install --frozen-lockfile
pnpm --dir extension exec eslint .
pnpm --dir extension exec playwright install chromium
node extension/test/browser/extension-smoke.mjs
```

`.github/workflows/extension-ci.yml` runs all of the above on `extension/**` changes. `./extension/test.sh` syntax-checks every `.js` outside `test/`, parses `manifest.json`, runs the `node:test` suites and enforces a coverage floor (writes `extension/coverage/lcov.info`; the floor covers the Node-imported test surface, not the browser path).

`./extension/test.sh` assumes the repository root. From another directory use a path that is valid there, such as `../extension/test.sh` from `app/`, or the script's absolute path: the script resolves its own directory for its files, but the invocation path itself depends on where you run it. It runs:

- `test/manifest.test.mjs` - MV3 manifest shape, a semver version, no background worker and no localhost host permissions, and every declared content script js/css file exists, with `node --check` over all `.js` files.
- `test/mapper.test.mjs` - `reportToRows` (full `OnCallPeriodReportResponse`, bare array, `SUNDAY_HOLIDAY` vs `WEEKDAY_SATURDAY`, allowances), plus `isoToMyhrDate`, `formatHours`, `allowanceOptionLabel`, `matchContributionOption` (no base-overtime substitution, exact allowance percentages) and the row filter/status-count helpers.
- `test/dom-actions.test.mjs` - mocked-DOM tests for `deleteNativeRow` (plain `.click()`, no synthetic mouse events, delete radio handling, success only once the row leaves `table3::db`, throws instead of logging a ghost row), `inspectNativeRowDetails`, `closeDeleteConfirmation`, and abort-aware `Stop` behaviour including cancelling a pending ADF bridge wait.

Tests import `content.js` with `globalThis.__DT_MYHR_TEST_MODE__ = true`, which skips the panel mount, `MutationObserver` and `window` listeners. Chrome runtime behaviour is unchanged.

`test/browser/extension-smoke.mjs` loads the unpacked `extension/` in real Chromium through Playwright, serves `test/browser/fixture.html` at the real MyHR host URL so the manifest match fires, and checks the mounted panel, version badge, Paste JSON of the 4-row fixture, filter pills and collapse/expand. It never talks to Oracle and never clicks Save/Continue/Submit.

### E2E against a real MyHR tab

`e2e/myhr-e2e.js` is a repeatable end-to-end suite driven through OpenCode's `browse` tool: mount and layout, log/collapse/native-view toggles, loading the `Paste JSON` fixture (the `Copy for MyHR` payload, accepted only after proving the panel is idle and that the fixture's dates and kinds loaded), filters, `Test 1 row`, mid-row `Stop`, Pane 2 `Edit`/`Delete` (including the `_afrrk` ghost-row regression check), clearing every run-created row before `Reset`, `Read hidden dates & hours` and `Paste JSON`. It returns `{ tab, version, passed, failed, skipped, total, results }` and never clicks Save, Continue or Submit. `passed` excludes skipped steps, so `passed + skipped + failed === total`.

See `e2e/README.md` for prerequisites (MyHR tab open and lent to `browse`), the safety guarantee and the `CONFIG` flags (`tab`, `runFullFill`, `cleanupAddedRows`).


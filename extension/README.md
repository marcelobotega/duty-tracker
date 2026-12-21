# Duty Tracker - MyHR Browser Extension

A lightweight, zero-build Manifest V3 extension for Oracle Fusion Cloud MyHR (`Manage Personal Contributions`), running unchanged in Chrome/Chromium and Firefox 128 or newer, plus Safari 18 or newer on macOS through a generated wrapper app.

## What it does (v1.0.0)

The panel mounts above MyHR's native `My Contributions` table and shows both sides of the job side by side (no tabs):

- **`1. Duty Tracker (Source to Import)`** - the hours you plan to add: **Duty Date**, **Day**, **Plan**, **Option**, **Hours**, totals, and per-row fill status. Filters: `All` / `Standby` / `Overtime` plus status pills `Pending`, `Added`, `Error` (which also counts `Unconfirmed` rows). `All` clears both filters.
- **`2. Currently in MyHR (Live Contributions)`** - a live read of MyHR's own table, with per-row **Edit** and **Delete** actions plus a `Show/Hide Processed` toggle. **Delete** waits until the row actually disappears from MyHR's table before reporting success, so a silent failure keeps the row, its cached date/hours, and surfaces an error instead of a ghost row.

Other behaviour:

- **Copy for MyHR -> Paste Clipboard** is the primary workflow: in the Duty Tracker desktop app open the period's Report segment, click **Copy for MyHR**, then click **Paste Clipboard** in the panel. **Paste JSON** loads the same report JSON from a textarea for older builds or hand-edited payloads.
- No local backend and no HTTP requests: the report travels on the clipboard, so the extension ships no background worker and keeps only the Oracle host permission alongside the `storage` and `clipboardRead` permissions.
- **Read hidden dates & hours** inspects rows you added manually in MyHR (ADF hides their date and hours behind the edit dialog) and fills in the real values.
- **Show original MyHR view** / **Back to Duty Tracker view** in the header swaps to MyHR's own table: the panel body collapses to the slim header bar so ADF can give the native table the full space, then swaps back.
- Shows `Show log` in the header, keeps the action buttons above the table, and sizes itself to the window (about 650-800px on a tall screen); each pane's table scrolls on its own with no clipped rows or buttons.
- To find that room the panel temporarily grows Oracle's fixed-height wrappers around the table region and restores them when you switch to the original MyHR view or collapse the panel.
- `Test 1 row` and `Fill selected -> MyHR` drive MyHR's `Manage Contributions` Oracle ADF dialog one row at a time, waiting for `AdfPage.PAGE.isSynchronizedWithServer()` between each step. **Stop** prevents any further row from starting: a row interrupted before the dialog **OK** is cancelled, its dialog closed (Delete's confirmation too), and returns to `Pending`. After **OK** the row is already staged, so confirmation runs to completion; if that confirmation cannot verify the new row, the row is marked `Unconfirmed` instead of being retried, and you must check MyHR before filling it again. Re-importing the same report keeps that contribution `Unconfirmed` rather than turning it back into Pending work; after you check MyHR, answer the row with `In MyHR` (already there, never fill it again) or `Not in MyHR` (missing, fill it again). An imported option that MyHR does not offer fails the fill before **OK** instead of falling back to base overtime.
- **Never** clicks **Save**, **Continue**, or **Submit** automatically, so you always review before submitting.

## Install (Load Unpacked)

The bundle is plain MV3 with no build step, so Chrome and Firefox load this `extension/` directory as is. Safari cannot: it needs the wrapper app built in the Safari section below. Firefox must be 128 or newer (`strict_min_version` in `manifest.json`): that is the first version that honours `content_scripts[].world: "MAIN"`, which the ADF bridge depends on.

### Chrome and Chromium browsers

1. Open `chrome://extensions`.
2. Enable **Developer mode** (top right).
3. Click **Load unpacked** and select this `extension/` directory.
4. Reload any MyHR tab that was already open.

### Firefox 128 or newer

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on...** and pick `extension/manifest.json`.
3. Reload any MyHR tab that was already open, then open **Manage Personal Contributions**.

Temporary add-ons last for the browser session only: Firefox drops them when it quits. Use the signed build below when the panel should survive a restart.

Firefox asks for the `storage` and `clipboardRead` permissions at install. Review or revoke them in `about:addons` -> **Duty Tracker - MyHR Helper** -> **Permissions**. A clipboard read also needs the site permission: when the panel reports that the browser blocked the clipboard read, allow clipboard access for the MyHR tab from the address-bar permission icon, or fall back to **Paste JSON**.

### Permanent internal distribution (Firefox)

Temporary add-ons disappear on restart, so sign the build through Mozilla's unlisted channel:

```bash
npx --yes web-ext sign \
  --source-dir extension \
  --channel unlisted \
  --ignore-files 'test/**' 'test.sh' 'e2e/**' 'README.md' \
  --api-key "$WEB_EXT_API_KEY" \
  --api-secret "$WEB_EXT_API_SECRET"
```

`WEB_EXT_API_KEY` and `WEB_EXT_API_SECRET` come from https://addons.mozilla.org/developers/addon/api/key/. An AMO account is enough: an unlisted add-on is signed without ever being listed publicly. The command writes a signed `.xpi` into `web-ext-artifacts/`, which installs by dragging it into `about:addons` or by opening it with Firefox. The `--ignore-files` patterns keep the unit suite and this README out of the signed package.

The fixed `browser_specific_settings.gecko.id` (`duty-tracker-myhr@marcelorodrigo.dev`) lets a new `.xpi` replace the previous install in place instead of showing up as a second add-on. There is no update URL, so updates mean signing a new build and installing that `.xpi`. Bump `version` in `extension/manifest.json` first, because AMO refuses a version it has already signed.

AMO has required `browser_specific_settings.gecko.data_collection_permissions` for new submissions since 3 November 2025, but Firefox only reads that key from 140 onward, and `web-ext lint` warns about it. This manifest leaves it out to keep Firefox 128 working. If AMO rejects the submission for the missing key, add `"data_collection_permissions": { "required": ["none"] }` next to the `gecko.id` and raise `strict_min_version` to `140.0`: the extension collects and transmits nothing.

### Safari 18 or newer (macOS)

Safari cannot load an unpacked WebExtension. It runs extensions that a macOS app embeds, so
`extension/safari/build.sh` stages the runtime files, converts them with Apple's
`safari-web-extension-converter` and writes an Xcode project. Full Xcode is required: the converter
ships with Xcode, not with the Command Line Tools.

```bash
./extension/safari/build.sh            # generate the project into extension/safari/dist
./extension/safari/build.sh --build    # generate, then compile with xcodebuild
./extension/safari/build.sh --open     # generate, then open the project in Xcode
```

`--out <dir>` writes the project somewhere else. The script copies only `manifest.json`,
`content.js`, `adf-bridge.js` and `styles.css` into a temporary directory, drops the Firefox-only
`browser_specific_settings` there, then deletes the copy, so `extension/` stays the single source.
It also settles both targets on `dev.marcelorodrigo.duty-tracker.myhr-safari` and
`dev.marcelorodrigo.duty-tracker.myhr-safari.Extension`, because Xcode 27's converter names the host
app after `--app-name` and the build rejects an embedded extension that does not sit under it. The
generated `extension/safari/dist/` directory is git-ignored.

Run the app once from Xcode, then open Safari -> **Settings** -> **Extensions** ->
**Duty Tracker MyHR** and enable it. Safari grants access per site: choose **Allow on
fa-evrw-saasfaprod1.fa.ocs.oraclecloud.com** (or **Always Allow**) and reload the MyHR tab. The
**Develop** menu, which hosts **Allow Unsigned Extensions**, only appears after **Safari Settings ->
Advanced -> Show features for web developers**.

Signing:

- `--build` on its own compiles an unsigned app (`CODE_SIGNING_ALLOWED=NO`). Safari runs such an
  app only while **Develop -> Allow Unsigned Extensions** is ticked, and that setting resets every
  time Safari restarts, so tick it again after each restart.
- `--build --sign "Developer ID Application: Name (TEAMID)"` signs with a real certificate; add
  `--team <team-id>` to set `DEVELOPMENT_TEAM`. A signed app keeps working across restarts and can
  be shared, with Gatekeeper approval on first launch.

The converter warns about `world` (Safari reports content script worlds as unsupported, so the ADF
sync bridge cannot read `AdfPage` and the panel falls back to its 1.5 second timeout between steps),
`clipboardRead` (Safari does not implement that permission) and `manifest.json is missing icons`
(the project falls back to Xcode's placeholder icon).

Because `clipboardRead` is unsupported, **Paste Clipboard** usually reports that the browser blocked
the read. Use **Paste JSON** and paste the `Copy for MyHR` payload into the textarea instead;
everything else works the same.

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

`.github/workflows/extension-ci.yml` runs all of the above on `extension/**` changes. `./extension/test.sh` syntax-checks every `.js` outside `test/`, `safari/build.sh` with `bash -n`, parses `manifest.json`, runs the `node:test` suites and enforces a coverage floor (writes `extension/coverage/lcov.info`; the floor covers the Node-imported test surface, not the browser path).

`./extension/test.sh` assumes the repository root. From another directory use a path that is valid there, such as `../extension/test.sh` from `app/`, or the script's absolute path: the script resolves its own directory for its files, but the invocation path itself depends on where you run it. It runs:

- `test/manifest.test.mjs` - MV3 manifest shape, a semver version, the `storage` and `clipboardRead` permissions, the Firefox `browser_specific_settings.gecko` id and `strict_min_version`, no background worker and no localhost host permissions, and every declared content script js/css file exists, with `node --check` over all `.js` files.
- `test/mapper.test.mjs` - `reportToRows` (full `OnCallPeriodReportResponse`, bare array, `SUNDAY_HOLIDAY` vs `WEEKDAY_SATURDAY`, allowances), plus `isoToMyhrDate`, `formatHours`, `allowanceOptionLabel`, `matchContributionOption` (no base-overtime substitution, exact allowance percentages) and the row filter/status-count helpers.
- `test/dom-actions.test.mjs` - mocked-DOM tests for `deleteNativeRow` (plain `.click()`, no synthetic mouse events, delete radio handling, success only once the row leaves `table3::db`, throws instead of logging a ghost row), `inspectNativeRowDetails`, `closeDeleteConfirmation`, and abort-aware `Stop` behaviour including cancelling a pending ADF bridge wait.
- `test/webext-api.test.mjs` - the cross-browser helpers (`getExtensionApi`, `readStorageKey`, `writeStorageValues`, `getExtensionVersion`) against both a promise-based `browser.storage.local` and a callback-based `chrome.storage.local`, including `runtime.lastError`, a missing API and a throwing API: every failure degrades quietly instead of breaking the panel.
- `test/safari-build.test.mjs` - `safari/build.sh` exists, is executable, passes `bash -n`, documents every flag in `--help`, and drives `xcrun safari-web-extension-converter --macos-only --copy-resources` over exactly the four runtime files. The test never invokes `xcrun`, so it also runs on the Linux CI runner.

Tests import `content.js` with `globalThis.__DT_MYHR_TEST_MODE__ = true`, which skips the panel mount, `MutationObserver` and `window` listeners. Browser runtime behaviour is unchanged: `content.js` resolves `globalThis.browser ?? globalThis.chrome` at call time, so the same file serves both stores.

`test/browser/extension-smoke.mjs` loads the unpacked `extension/` in real Chromium through Playwright, serves `test/browser/fixture.html` at the real MyHR host URL so the manifest match fires, and checks the mounted panel, version badge, Paste JSON of the 4-row fixture, filter pills and collapse/expand. It never talks to Oracle and never clicks Save/Continue/Submit.

### E2E against a real MyHR tab

`e2e/myhr-e2e.js` is a repeatable end-to-end suite driven through OpenCode's `browse` tool: mount and layout, log/collapse/native-view toggles, loading the `Paste JSON` fixture (the `Copy for MyHR` payload, accepted only after proving the panel is idle and that the fixture's dates and kinds loaded), filters, `Test 1 row`, mid-row `Stop`, Pane 2 `Edit`/`Delete` (including the `_afrrk` ghost-row regression check), clearing every run-created row before `Reset`, `Read hidden dates & hours` and `Paste JSON`. It returns `{ tab, version, passed, failed, skipped, total, results }` and never clicks Save, Continue or Submit. `passed` excludes skipped steps, so `passed + skipped + failed === total`.

See `e2e/README.md` for prerequisites (MyHR tab open and lent to `browse`), the safety guarantee and the `CONFIG` flags (`tab`, `runFullFill`, `cleanupAddedRows`).


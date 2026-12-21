# MyHR E2E suite (`myhr-e2e.js`)

Repeatable end-to-end checks for the Duty Tracker MyHR helper, driven through OpenCode's `browse` tool against a real Oracle Fusion MyHR tab.

## Prerequisites

1. The extension is loaded unpacked (see `../README.md`) and its version badge shows in the panel.
2. You are signed in to Oracle Fusion MyHR with **Manage Personal Contributions** open, so the panel has mounted.
3. That tab is lent to `browse` in OpenCode, or you pass its id in `CONFIG.tab`.

The suite loads its 4-row fixture through **Paste JSON** (the same JSON Duty Tracker's **Copy for MyHR** puts on the clipboard), so no local backend server is needed.

## Run it

From OpenCode's Code Mode `execute` tool, run the file contents:

```js
// simplest: paste the whole of e2e/myhr-e2e.js into execute
```

The resolved value is `{ tab, version, passed, failed, skipped, total, results }`, where each `results` entry is `{ name, pass, skipped, detail }`. A step whose precondition never appeared (for example, Fill finishing before Stop lands) records `skipped` or `inconclusive` instead of a pass. `passed` excludes skipped steps, so `passed + skipped + failed === total`. Failures never throw out of the suite: they are collected per step so one broken selector does not hide the rest.

## Safety

The suite **never** clicks Save, Continue, Submit or any other server-committing MyHR button. Every click goes through the extension's own panel inside `#duty-tracker-myhr-host`; a guard rejects any click whose label matches `save`, `continue` or `submit`.

The deliberate exception is documented in the file: `Test 1 row`, `Fill selected` and per-row `Add` drive the extension's own ADF fill, which clicks the `Manage Contributions` dialog OK. That dialog only stages rows; the page-level Continue/Submit is never touched, so nothing is submitted to MyHR.

Rows are created in MyHR only when the suite exercises `Test 1 row`, `Fill selected`, per-row `Add`, or `CONFIG.runFullFill`. Set `cleanupAddedRows: true` to delete exactly those rows again at the end (tracked by `_afrrk`).

`cleanupAddedRows: true` deletes only rows the suite could attribute to this run, so it does not currently guarantee a clean MyHR: if a fill stages a row and then fails its own check before the new `_afrrk` can be read, the step records that gap, the `cleanup` step fails instead of claiming success, and you must inspect MyHR and reconcile the remaining rows by hand before submitting anything. `pane1_reset_and_single_add` also clears every run-created row before it clicks `Reset`, so an earlier step cannot leave a row that the per-row `Add` would stage a second time.

Before each `allPending` gate, and after `deleteRunCreatedRows` confirms its deletions are gone, the suite answers **Not in MyHR** for a panel row left `Unconfirmed`. It first checks MyHR's own rows and refuses, reporting the row, when MyHR still shows that date (or a hidden date) that may be the same contribution: the suite never claims a row is missing without checking, and `Unconfirmed` is the one state `Reset` deliberately keeps out of `Pending`.

## CONFIG flags

```js
const CONFIG = {
  tab: null,              // auto-detects the oraclecloud.com Manage Personal Contributions tab
  runFullFill: false,     // true: fill every remaining selected row after the Stop test
  cleanupAddedRows: false // true: delete New rows created during this run via Pane 2 Delete
};
```

- `tab`: pass a tab id or chosen id from `tools.browse.tabs` to pin the run.
- `runFullFill`: adds a `full_fill` step; this writes real rows and takes a while.
- `cleanupAddedRows`: adds a `cleanup` step that deletes only `_afrrk` keys added during this run. Pre-existing rows are never touched.

## Steps

| Step | Covers |
| --- | --- |
| `extension_mounted_and_layout` | shadow root, version badge, shell height > 300px, no viewport clipping |
| `log_toggle` | `Show log` / `Hide log`, left visible for diagnostics |
| `collapse_expand` | `Collapse` (< 60px) and `Expand` |
| `native_view_toggle` | `Show original MyHR view` / `Back to Duty Tracker view` |
| `load_source` | `Paste JSON` fixture (the `Copy for MyHR` payload); waits for the panel to be idle and for the fixture's dates before any write step runs |
| `filter_pills_and_select_all` | Standby, Overtime, select-all while filtered, Pending, Added, Error, All |
| `show_processed_toggle` | Show/Hide Processed |
| `test_1_row` | one ADF fill, Pane 1 Added count and Pane 2 New count increments |
| `mid_row_stop` | Stop mid-run, `d2` closed, no stuck `Filling...`, log has `Stopped by user.` |
| `pane2_edit_escape` | Pane 2 `Edit`, closes Oracle dialog with Escape |
| `pane2_delete_verified` | Pane 2 `Delete`, row count decrements and `_afrrk` leaves `table3::db` (v0.3.3 ghost-row regression) |
| `pane1_reset_and_single_add` | clears every run-created row, then `Reset` and per-row `Add` |
| `read_hidden_if_unsynced` | `Read hidden dates & hours`, or `skipped:` when every detail was already cached |
| `paste_json` | 4-row payload loads cleanly |
| `full_fill`, `cleanup` | only with the matching CONFIG flag |

Syntax is checked by `../test.sh`, so a broken E2E script fails the static check even though the suite itself only runs inside `browse`.

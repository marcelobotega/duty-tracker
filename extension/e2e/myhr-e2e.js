// Duty Tracker - MyHR helper: OpenCode `browse` E2E suite.
//
// Run this file from OpenCode's Code Mode `execute` tool (paste its contents, or
// execute the file) with the MyHR tab open and lent to `browse`.
//
// SAFETY RULE (never relaxed): this suite NEVER clicks Save, Continue, Submit or
// any other server-committing MyHR button. Every click goes through the
// extension's own panel (inside #duty-tracker-myhr-host); Oracle's dialogs are
// only opened/closed by the extension and dismissed with Escape. The one
// exception is deliberate and documented: `Test 1 row` / `Fill selected` /
// per-row `Add` drive the extension's own ADF fill, which clicks the
// `Manage Contributions` dialog OK. That dialog is a staging form; the final
// Continue/Submit on the page is still never touched, so nothing is submitted.
//
// The IIFE shape matters: no top-level `return`, so `node --check` passes AND the
// resolved object becomes the Code Mode result.

(async () => {
  'use strict';

  const CONFIG = {
    tab: null, // auto-detects open oraclecloud.com Manage Personal Contributions tab
    runFullFill: false, // set true to fill all remaining rows after Stop test
    cleanupAddedRows: false, // set true to delete New rows created during this run via Pane 2 Delete
  };

  const HOST_ID = 'duty-tracker-myhr-host';
  const SERVER_ACTION_RE = /(^|\s)(save|continue|submit)(\s|$)/i;
  const ORACLE_TABLE_RE = '[id$=":AT3:_ATp:table3::db"]';

  // 4 rows: 2 standby (Mon-Sat + Sunday/holiday), 1 overtime, 1 50% allowance.
  const FIXTURE = {
    periodId: 0,
    periodStart: '2026-01-05T00:00:00',
    periodEnd: '2026-01-12T00:00:00',
    standbyLines: [
      { date: '2026-01-05', dayLabel: 'Monday', hours: 24, rateType: 'WEEKDAY_SATURDAY', capped: false },
      { date: '2026-01-06', dayLabel: 'Tuesday', hours: 24, rateType: 'SUNDAY_HOLIDAY', capped: false },
    ],
    overtimeLines: [
      { date: '2026-01-07', isAllowanceEntry: false, allowancePercentage: null, hours: 2 },
      { date: '2026-01-08', isAllowanceEntry: true, allowancePercentage: 50, hours: 1.5 },
    ],
  };

  const results = [];
  let tabId = null;

  /** ISO `YYYY-MM-DD` to the `DD-MM-YYYY` MyHR shows in Pane 1. */
  function dmy(isoDate) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoDate || ''));
    return m ? m[3] + '-' + m[2] + '-' + m[1] : String(isoDate || '');
  }

  const FIXTURE_DATES = FIXTURE.standbyLines
    .concat(FIXTURE.overtimeLines)
    .map((line) => dmy(line.date));

  function must(condition, message) {
    if (!condition) throw new Error(message);
  }

  async function check(name, fn) {
    try {
      const detail = await fn();
      const text = detail === undefined ? 'ok' : detail;
      // A step that could not create its precondition records a skip, not a pass.
      const skipped = typeof text === 'string' && /^(skipped|inconclusive)\b/i.test(text);
      results.push({ name, pass: true, skipped, detail: text });
      return true;
    } catch (err) {
      results.push({ name, pass: false, skipped: false, detail: err && err.message ? err.message : String(err) });
      return false;
    }
  }

  // ---------------------------------------------------------------------------
  // browse plumbing
  // ---------------------------------------------------------------------------

  async function sleep(ms) {
    await tools.browse.wait_for({ tab: tabId, ms });
  }

  async function inPage(fn, arg) {
    const call = arg === undefined ? '()' : '(' + JSON.stringify(arg) + ')';
    const out = await tools.browse.eval({ tab: tabId, expression: '(' + fn.toString() + ')' + call });
    if (!out) return undefined;
    if (out.truncated) throw new Error('page result truncated: ' + out.truncated);
    return out.value;
  }

  async function until(label, predicate, arg, options) {
    const opts = options || {};
    const timeoutMs = opts.timeoutMs || 20000;
    const intervalMs = opts.intervalMs || 250;
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const value = await inPage(predicate, arg);
      if (value) return value;
      await sleep(intervalMs);
    }
    throw new Error('timed out after ' + timeoutMs + 'ms waiting for ' + label);
  }

  const FX = {
    shadowState: function () {
      const host = document.getElementById('duty-tracker-myhr-host');
      const sr = host && host.shadowRoot;
      if (!sr) return { mounted: false };
      const q = (sel) => sr.querySelector(sel);
      const all = (sel) => Array.from(sr.querySelectorAll(sel));
      const txt = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
      const visible = (el) => Boolean(el) && window.getComputedStyle(el).display !== 'none';
      const shell = q('.shell');
      const rect = shell ? shell.getBoundingClientRect() : null;
      const isDataRow = (tr) => Boolean(tr.querySelector('td')) && !tr.querySelector('td.empty');
      const importRows = all('#import-tbody tr').filter(isDataRow);
      const myhrRows = all('#myhr-tbody tr').filter(isDataRow);
      const chip = (label) => {
        const m = txt(q('#import-summary')).match(new RegExp(label + ':\\s*([\\d.]+)'));
        return m ? Number(m[1]) : null;
      };
      const statusOf = (tr) => {
        const cell = tr.querySelector('td[class^="status-"]');
        return cell ? String(cell.className).replace('status-', '') : '';
      };
      const kindOf = (tr) => {
        const pill = tr.querySelector('.pill');
        const m = pill ? String(pill.className).match(/pill-(standby|overtime|allowance|other)/) : null;
        return m ? m[1] : null;
      };
      const activeFilter = q('.filter-pill.active[data-filter]');
      const activeStatus = q('.filter-pill.active[data-status]');
      return {
        mounted: true,
        version: txt(q('.badge-version')),
        shellHeight: rect ? Math.round(rect.height) : 0,
        shellBottom: rect ? Math.round(rect.bottom) : 0,
        viewportHeight: window.innerHeight,
        collapsed: Boolean(shell && shell.classList.contains('is-collapsed')),
        logVisible: visible(q('#logs')),
        logText: txt(q('#logs')),
        logButton: txt(q('#btn-toggle-logs')),
        collapseButton: txt(q('#btn-collapse')),
        nativeButton: txt(q('#btn-toggle-native')),
        nativeHiddenCount: document.querySelectorAll('.dt-myhr-hidden-native').length,
        errorBanner: visible(q('#error-banner')) ? txt(q('#error-banner')) : null,
        activeFilter: activeFilter ? activeFilter.dataset.filter : null,
        activeStatus: activeStatus ? activeStatus.dataset.status : null,
        importRowCount: importRows.length,
        importStatuses: importRows.map(statusOf),
        importKinds: importRows.map(kindOf),
        importDates: importRows.map((tr) => txt(tr.children[1]) || txt(tr.children[0])),
        importChecked: importRows.filter((tr) => {
          const box = tr.querySelector('input[type="checkbox"]');
          return box ? box.checked : false;
        }).length,
        addedChip: chip('Added'),
        standbyChip: chip('Standby'),
        overtimeChip: chip('Overtime'),
        allowanceChip: chip('Allowance'),
        myhrNewCount: Number(txt(q('#myhr-new-count')) || 0),
        myhrRowCount: myhrRows.length,
        myhrDates: myhrRows.map((tr) => txt(tr.children[0])),
        syncButtonText: txt(q('#btn-sync-details')),
        syncDisabled: Boolean(q('#btn-sync-details') && q('#btn-sync-details').disabled),
        processedButton: txt(q('#btn-toggle-processed')),
        stopImportVisible: visible(q('#btn-stop-import')),
        stopImportText: txt(q('#btn-stop-import')),
        checkAll: Boolean(q('#check-all') && q('#check-all').checked),
        pasteVisible: visible(q('#paste-box')),
        filling: importRows.some((tr) => tr.className.indexOf('row-filling') >= 0),
      };
    },
    clickPanel: function (selectorText) {
      const host = document.getElementById('duty-tracker-myhr-host');
      const sr = host && host.shadowRoot;
      if (!sr) return { ok: false, reason: 'panel not mounted' };
      const el = sr.querySelector(selectorText);
      if (!el) return { ok: false, reason: 'missing ' + selectorText };
      const label = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (/(^|\s)(save|continue|submit)(\s|$)/i.test(label)) {
        return { ok: false, reason: 'blocked server action: ' + label };
      }
      if (el.disabled) return { ok: false, reason: 'disabled: ' + label, disabled: true };
      el.click();
      return { ok: true, label, text: label };
    },
    clickRowAction: function (args) {
      const host = document.getElementById('duty-tracker-myhr-host');
      const sr = host && host.shadowRoot;
      if (!sr) return { ok: false, reason: 'panel not mounted' };
      const rows = Array.from(sr.querySelectorAll(args.tbody + ' tr')).filter((tr) =>
        tr.querySelector(args.action)
      );
      const row = args.index < 0 ? rows[rows.length - 1] : rows[args.index];
      if (!row) return { ok: false, reason: 'no row at index ' + args.index + ' in ' + args.tbody };
      const btn = row.querySelector(args.action);
      const label = (btn.textContent || '').replace(/\s+/g, ' ').trim();
      if (/(^|\s)(save|continue|submit)(\s|$)/i.test(label)) {
        return { ok: false, reason: 'blocked server action: ' + label };
      }
      btn.click();
      return { ok: true, label, count: rows.length };
    },
    deleteRowByAfrrk: function (args) {
      // One lookup and one click: the row and its button can never drift apart between two calls.
      const host = document.getElementById('duty-tracker-myhr-host');
      const sr = host && host.shadowRoot;
      if (!sr) return { ok: false, reason: 'panel not mounted' };
      const row = sr.querySelector(
        '#myhr-tbody tr[data-afrrk="' + String(args.afrrk) + '"]'
      );
      if (!row) return { ok: false, reason: 'no Pane 2 row for _afrrk #' + args.afrrk };
      const btn = row.querySelector('[data-act="delete"]');
      if (!btn) return { ok: false, reason: 'row #' + args.afrrk + ' has no delete action' };
      if (btn.disabled) return { ok: false, reason: 'row #' + args.afrrk + ' delete is disabled' };
      btn.click();
      return { ok: true, afrrk: String(args.afrrk) };
    },
    setPasteValue: function (json) {
      const host = document.getElementById('duty-tracker-myhr-host');
      const sr = host && host.shadowRoot;
      const ta = sr && sr.querySelector('#paste-input');
      if (!ta) return false;
      ta.value = json;
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      return ta.value.length > 0;
    },
    rowPredicate: function (args) {
      const host = document.getElementById('duty-tracker-myhr-host');
      const sr = host && host.shadowRoot;
      if (!sr) return false;
      const q = (sel) => sr.querySelector(sel);
      const all = (sel) => Array.from(sr.querySelectorAll(sel));
      const txt = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
      const isDataRow = (tr) => Boolean(tr.querySelector('td')) && !tr.querySelector('td.empty');
      const importRows = all('#import-tbody tr').filter(isDataRow);
      const statuses = importRows.map((tr) => {
        const cell = tr.querySelector('td[class^="status-"]');
        return cell ? String(cell.className).replace('status-', '') : '';
      });
      const filling = importRows.some((tr) => tr.className.indexOf('row-filling') >= 0);
      const addedMatch = txt(q('#import-summary')).match(/Added:\s*(\d+)/);
      const added = addedMatch ? Number(addedMatch[1]) : 0;
      const newCount = Number(txt(q('#myhr-new-count')) || 0);
      if (args.added !== undefined && added !== args.added) return false;
      if (args.newCount !== undefined && newCount !== args.newCount) return false;
      if (args.rows !== undefined && importRows.length !== args.rows) return false;
      if (args.dates !== undefined) {
        // A row count alone cannot prove a fresh import: compare the displayed dates to the
        // fixture, so a queue left by an earlier run never satisfies the wait.
        const shown = importRows.map((tr) => txt(tr.children[1])).sort().join(',');
        const expected = args.dates.slice().sort().join(',');
        if (shown !== expected) return false;
      }
      if (args.noFilling && filling) return false;
      if (args.allPending && statuses.some((s) => s !== 'pending')) return false;
      if (args.noAdded && statuses.some((s) => s === 'added')) return false;
      return true;
    },
    oracleKeys: function () {
      const db = document.querySelector('[id$=":AT3:_ATp:table3::db"]');
      if (!db) return null;
      return Array.from(db.querySelectorAll('tr[_afrrk]')).map((tr) => String(tr.getAttribute('_afrrk')));
    },
    // Strict absence: a missing table answers false, never "the row is gone".
    oracleGone: function (afrrk) {
      const db = document.querySelector('[id$=":AT3:_ATp:table3::db"]');
      if (!db) return false;
      return !Array.from(db.querySelectorAll('tr[_afrrk]')).some(
        (tr) => String(tr.getAttribute('_afrrk')) === String(afrrk)
      );
    },
    // Self-contained (until() serializes this into page scope): is the log shown or hidden?
    logDisplay: function (expectedVisible) {
      const host = document.getElementById('duty-tracker-myhr-host');
      const sr = host && host.shadowRoot;
      const logs = sr && sr.querySelector('#logs');
      const visible = Boolean(logs) && window.getComputedStyle(logs).display !== 'none';
      return expectedVisible ? visible : !visible;
    },
    // The panel is idle when Stop is hidden; Delete stays disabled until its finally runs.
    stopHidden: function () {
      const host = document.getElementById('duty-tracker-myhr-host');
      const sr = host && host.shadowRoot;
      const stop = sr && sr.querySelector('#btn-stop-myhr');
      return Boolean(stop) && window.getComputedStyle(stop).display === 'none';
    },
  };

  async function snap() {
    return inPage(FX.shadowState);
  }

  async function clickPanel(selectorText) {
    const res = await inPage(FX.clickPanel, selectorText);
    must(res && res.ok, 'click ' + selectorText + ' failed: ' + (res ? res.reason : 'no result'));
    return res;
  }

  async function clickRowAction(tbody, action, index) {
    const res = await inPage(FX.clickRowAction, { tbody, action, index });
    must(res && res.ok, 'row action ' + action + ' failed: ' + (res ? res.reason : 'no result'));
    return res;
  }

  /** Reads the Oracle row keys, answering null when `table3::db` is gone rather than "no rows". */
  async function oracleKeysStrict() {
    const keys = await inPage(FX.oracleKeys);
    return Array.isArray(keys) ? keys.map(String) : null;
  }

  async function waitIdle(timeoutMs) {
    await until(
      'panel idle',
      FX.rowPredicate,
      { noFilling: true },
      { timeoutMs: timeoutMs || 30000 }
    );
    // `noFilling` only looks at Pane 1 rows: Read hidden dates & hours sets state.running without
    // marking any row filling, and the panel disables its controls while Stop is visible.
    await until('panel Stop hidden', FX.stopHidden, undefined, { timeoutMs: timeoutMs || 30000 });
  }

  /**
   * Records every `_afrrk` that appeared since `keysBefore`. Called on success and on failure: a
   * row MyHR staged before its check threw is still a row this run added.
   */
  async function recordAdditions(keysBefore, label) {
    try {
      const keysAfter = await oracleKeysStrict();
      if (keysAfter === null) {
        run.unattributed.push(label);
        return [];
      }
      const added = keysAfter.filter((key) => keysBefore.indexOf(key) < 0);
      added.forEach((key) => run.addedKeys.add(key));
      return added;
    } catch (err) {
      // A failed read cannot attribute the rows: say so instead of assuming there are none.
      run.unattributed.push(label);
      return [];
    }
  }

  /**
   * Runs a mutating step and records the rows it staged even when one of its checks fails, so the
   * cleanup step can never report success while this run's row survives unattributed.
   */
  async function withAttribution(keysBefore, label, fn) {
    try {
      return await fn();
    } catch (err) {
      const recorded = await recordAdditions(keysBefore, label);
      const note = recorded.length
        ? 'recorded _afrrk ' + recorded.join(',') + ' for cleanup'
        : 'no attributable new _afrrk';
      // A thrown non-Error has no message: stringify it instead of reporting "undefined".
      const reason = err instanceof Error ? err.message : String(err);
      throw new Error(reason + ' (' + note + ')');
    }
  }

  /**
   * Answers "Not in MyHR" for Unconfirmed panel rows the suite can prove are not staged.
   *
   * Reset keeps an Unconfirmed row out of Pending on purpose, so a queue holding one can never
   * satisfy a later `allPending` gate. The suite may answer the panel's question only after
   * actually checking MyHR: a row whose date (or a hidden date) still appears there is refused
   * with a message, because two contributions on one date cannot be told apart from the panel.
   */
  async function reconcileUnconfirmedRows(label) {
    await waitIdle(60000);
    let released = 0;
    for (let attempt = 0; attempt < 12; attempt += 1) {
      const state = await snap();
      const index = state.importStatuses.indexOf('unconfirmed');
      if (index < 0) return released;

      const rowDate = state.importDates[index];
      // A hidden date cannot be compared, so treat it as "may be this contribution" as well.
      const myhrMayHoldIt = state.myhrDates.some(
        (date) => date === rowDate || /hidden/i.test(String(date))
      );
      must(
        !myhrMayHoldIt,
        label + ' cannot answer "Not in MyHR" for ' + rowDate +
          ': MyHR still shows a row that may be this contribution, so check and reconcile it by hand'
      );

      await clickRowAction('#import-tbody', '[data-act="reconcile-pending"]', 0);
      released += 1;
    }
    must(false, label + ' still has Unconfirmed rows after 12 reconcile clicks');
    return released;
  }

  /**
   * Deletes every row this run created, checking each one really left `table3::db` before it is
   * forgotten. A key whose removal cannot be confirmed is reported, never assumed deleted.
   */
  async function deleteRunCreatedRows(label) {
    let deleted = 0;
    for (let attempt = 0; attempt < 20; attempt += 1) {
      // Strict reads: a missing table means "unconfirmed", never "no rows left".
      const keys = await oracleKeysStrict();
      must(keys !== null, 'table3::db disappeared before ' + label + '; removal is unconfirmed');
      const remaining = keys.filter((key) => run.addedKeys.has(key));
      if (remaining.length === 0) break;

      // Strict: only a row this run created, matched by its recorded _afrrk, clicked in one call.
      const targetKey = String(remaining[0]);
      const clicked = await inPage(FX.deleteRowByAfrrk, { afrrk: targetKey });
      must(
        clicked && clicked.ok,
        label + ' delete failed for row #' + targetKey + ': ' + (clicked ? clicked.reason : 'no result')
      );

      try {
        await until(label + ' delete settled', FX.oracleGone, targetKey, { timeoutMs: 40000 });
      } catch (err) {
        // Keep going so the final check reports the surviving key with a clear message.
        break;
      }
      const after = await oracleKeysStrict();
      must(after !== null, 'table3::db disappeared during ' + label + '; removal is unconfirmed');
      if (after.indexOf(targetKey) >= 0) break;

      // Delete's own finally re-enables the panel buttons: wait for idle before the next round,
      // otherwise the next Delete click lands on a disabled button.
      await until('panel idle after ' + label, FX.stopHidden, undefined, { timeoutMs: 30000 });

      deleted += 1;
      // Only forget a key once its absence is confirmed: a baseline diff or a count drop alone
      // must never make an unrelated row deletable or hide a surviving target.
      run.addedKeys.delete(targetKey);
    }

    const remainingKeys = await oracleKeysStrict();
    must(
      remainingKeys !== null,
      'table3::db disappeared during the final ' + label + ' check; removal is unconfirmed'
    );
    const remaining = remainingKeys.filter((key) => run.addedKeys.has(key));
    must(remaining.length === 0, label + ' left _afrrk behind: ' + remaining.join(','));

    // Every row this run staged is confirmed gone, so an Unconfirmed panel row cannot be one of
    // ours in MyHR: release it, or the next `allPending` gate dead-ends on it.
    const released = await reconcileUnconfirmedRows(label);
    return { deleted, released };
  }

  // "All" clears both the type filter and the status filter.
  async function clearFilters() {
    const before = await snap();
    if (before.activeFilter !== 'all' || before.activeStatus !== null) {
      await clickPanel('.filter-pill[data-filter="all"]');
    }
    const after = await snap();
    must(
      after.activeFilter === 'all' && after.activeStatus === null,
      'could not clear filters (filter=' + after.activeFilter + ', status=' + after.activeStatus + ')'
    );
    return after;
  }

  async function selectAll() {
    const s = await clearFilters();
    if (!s.checkAll) await clickPanel('#check-all');
    const after = await snap();
    must(after.checkAll, 'could not select all visible rows');
    return after;
  }

  function diffKeys(before, after) {
    const afterSet = new Set(after);
    return before.filter((key) => !afterSet.has(key));
  }

  // ---------------------------------------------------------------------------
  // Step 0: resolve the tab
  // ---------------------------------------------------------------------------

  const run = {
    addedKeys: new Set(),
    // Mutating steps whose staged rows could not be attributed to this run (missing table, failed
    // read). Cleanup reports these as incomplete instead of claiming a clean run.
    unattributed: [],
    lastAddedDate: null,
    source: 'unknown',
    version: null,
    tabTitle: null,
    tabUrl: null,
  };

  async function resolveTab() {
    if (CONFIG.tab !== null && CONFIG.tab !== undefined) {
      tabId = CONFIG.tab;
      return;
    }
    const listing = await tools.browse.tabs({ action: 'list' });
    const tabs = (listing && listing.tabs) || [];
    const matching = tabs.filter((entry) => {
      const url = String(entry.url || '');
      return url.indexOf('oraclecloud.com') >= 0 && /hcmUI|Manage Personal Contributions/i.test(url);
    });
    const titled = tabs.filter((entry) =>
      String(entry.title || '').includes('Manage Personal Contributions')
    );
    const chosen = matching[0] || titled[0] || null;
    must(
      chosen,
      'no MyHR tab found; open Manage Personal Contributions and lend the tab to browse, or set CONFIG.tab'
    );
    tabId = chosen.tab !== undefined ? chosen.tab : chosen.tabId;
    run.tabTitle = chosen.title || null;
    run.tabUrl = chosen.url || null;
  }

  const tabOk = await check('resolve_myhr_tab', async () => {
    await resolveTab();
    must(tabId !== null && tabId !== undefined, 'tab id unresolved');
    const snap0 = await snap();
    must(snap0 && snap0.mounted, 'panel not mounted yet; waiting for extension to mount failed');
    return 'tab ' + tabId + ' (' + (run.tabTitle || run.tabUrl || 'untitled') + ')';
  });

  if (!tabOk) {
    return {
      tab: tabId,
      version: null,
      passed: 0,
      failed: results.filter((r) => !r.pass).length,
      skipped: 0,
      total: results.length,
      results,
    };
  }

  // ---------------------------------------------------------------------------
  // 1. Mount + layout
  // ---------------------------------------------------------------------------

  await check('extension_mounted_and_layout', async () => {
    await until('panel mounted', () => Boolean(document.getElementById('duty-tracker-myhr-host') && document.getElementById('duty-tracker-myhr-host').shadowRoot), undefined, { timeoutMs: 15000 });
    const s = await snap();
    must(s.mounted, 'shadow root not accessible');
    must(/^v\d+\.\d+\.\d+/.test(s.version), 'version badge missing, got "' + s.version + '"');
    run.version = s.version.replace(/^v/, '');
    must(s.shellHeight > 300, 'shell height ' + s.shellHeight + 'px is not > 300px');
    must(
      s.shellBottom <= s.viewportHeight + 1,
      'panel clipped at viewport bottom: bottom=' + s.shellBottom + ' viewport=' + s.viewportHeight
    );
    return 'v' + run.version + ', shell ' + s.shellHeight + 'px, bottom ' + s.shellBottom + '/' + s.viewportHeight;
  });

  // ---------------------------------------------------------------------------
  // 2. Log toggle (left visible at the end for diagnostics)
  // ---------------------------------------------------------------------------

  await check('log_toggle', async () => {
    // The suite deliberately leaves the log visible for diagnostics, so a re-run on the same tab
    // starts with it open. Normalize before asserting the open/hidden/open sequence.
    if ((await snap()).logButton === 'Hide log') {
      await clickPanel('#btn-toggle-logs');
      await until('log hidden before the toggle test', FX.logDisplay, false);
    }

    await clickPanel('#btn-toggle-logs');
    let s = await until('log visible', FX.logDisplay, true);
    s = await snap();
    must(s.logButton === 'Hide log', 'expected "Hide log", got "' + s.logButton + '"');

    await clickPanel('#btn-toggle-logs');
    await until('log hidden', FX.logDisplay, false);

    await clickPanel('#btn-toggle-logs');
    const finalSnap = await until('log visible again', FX.logDisplay, true);
    must(finalSnap, 'log did not stay visible');
    return 'toggled twice, log left visible (' + (await snap()).logButton + ')';
  });

  // ---------------------------------------------------------------------------
  // 3. Collapse / expand
  // ---------------------------------------------------------------------------

  await check('collapse_expand', async () => {
    const expanded = await snap();
    must(!expanded.collapsed, 'panel already collapsed before test');

    await clickPanel('#btn-collapse');
    const collapsed = await until('collapsed shell < 60px', () => {
      const sr = document.getElementById('duty-tracker-myhr-host').shadowRoot;
      const shell = sr.querySelector('.shell');
      if (!shell || !shell.classList.contains('is-collapsed')) return false;
      return Math.round(shell.getBoundingClientRect().height) < 60;
    });
    must(collapsed, 'shell did not collapse');

    await clickPanel('#btn-collapse');
    const restored = await until('expanded shell > 300px', () => {
      const sr = document.getElementById('duty-tracker-myhr-host').shadowRoot;
      const shell = sr.querySelector('.shell');
      if (!shell || shell.classList.contains('is-collapsed')) return false;
      return Math.round(shell.getBoundingClientRect().height) > 300;
    });
    must(restored, 'shell height not restored');
    return 'collapsed below 60px, restored above 300px';
  });

  // ---------------------------------------------------------------------------
  // 4. Native MyHR view toggle
  // ---------------------------------------------------------------------------

  await check('native_view_toggle', async () => {
    const before = await snap();
    must(before.nativeButton === 'Show original MyHR view', 'unexpected native button: "' + before.nativeButton + '"');

    await clickPanel('#btn-toggle-native');
    const native = await until('native view active', () => {
      const sr = document.getElementById('duty-tracker-myhr-host').shadowRoot;
      return document.querySelectorAll('.dt-myhr-hidden-native').length === 0 &&
        (sr.querySelector('#btn-toggle-native').textContent || '').includes('Back to Duty Tracker view');
    });
    must(native, 'native MyHR view did not activate');

    await clickPanel('#btn-toggle-native');
    const back = await until('back to panel view', () => {
      const sr = document.getElementById('duty-tracker-myhr-host').shadowRoot;
      const shell = sr.querySelector('.shell');
      return document.querySelectorAll('.dt-myhr-hidden-native').length === 1 &&
        shell && !shell.classList.contains('is-collapsed') &&
        Math.round(shell.getBoundingClientRect().height) > 300;
    });
    must(back, 'panel view did not restore (class or height)');
    return 'native container class removed then restored, height back above 300px';
  });

  // ---------------------------------------------------------------------------
  // 5. Load source: Paste JSON fixture (the payload "Copy for MyHR" copies)
  // ---------------------------------------------------------------------------

  const sourceOk = await check('load_source', async () => {
    let s = await snap();

    if (!s.pasteVisible) await clickPanel('#btn-toggle-paste');

    // Load Pasted JSON refuses the import while an operation is running, and a refusal leaves the
    // previous queue untouched. Prove the panel is idle and then that the queue really holds the
    // fixture before any later step is allowed to write to MyHR.
    await waitIdle(60000);

    // The extension has no local backend: the report JSON travels from Duty Tracker's
    // "Copy for MyHR" (clipboard) into Paste Clipboard / Paste JSON.
    const written = await inPage(FX.setPasteValue, JSON.stringify(FIXTURE));
    must(written, 'could not write the paste fixture');
    await clickPanel('#btn-parse-json');
    // A queue left Unconfirmed keeps those contributions unconfirmed through the import, so the
    // `allPending` gate below could never pass. Release the rows MyHR no longer shows first.
    const released = await reconcileUnconfirmedRows('load_source');
    await until(
      'fixture rows loaded',
      FX.rowPredicate,
      { rows: 4, allPending: true, dates: FIXTURE_DATES },
      { timeoutMs: 15000 }
    );

    s = await snap();
    must(!s.errorBanner, 'the fixture import reported an error: ' + s.errorBanner);
    must(s.importRowCount === 4, 'expected 4 fixture rows, got ' + s.importRowCount);
    must(
      s.importDates.join(',') === FIXTURE_DATES.join(','),
      'imported dates are not the fixture: ' + s.importDates.join(',')
    );
    must(
      s.importKinds.join(',') === 'standby,standby,overtime,allowance',
      'imported kinds are not the fixture: ' + s.importKinds.join(',')
    );
    run.source = 'paste-json (Copy for MyHR payload)';
    return (
      run.source +
      ' -> 4 rows (2 standby, 1 overtime, 1 allowance) for ' +
      FIXTURE_DATES.join(' ') +
      (released ? '; released ' + released + ' Unconfirmed row(s)' : '')
    );
  });

  // Mutating checks stage rows in MyHR. When the fixture never loaded, skip them instead of
  // filling whatever queue happened to be on the page before the run.
  const checkWrite = async (name, fn) => {
    if (!sourceOk) {
      await check(name, async () => 'skipped: fixture load failed, no MyHR row was staged');
      return;
    }
    await check(name, fn);
  };

  // ---------------------------------------------------------------------------
  // 6. Filter pills + select-all while filtered
  // ---------------------------------------------------------------------------

  await check('filter_pills_and_select_all', async () => {
    let s = await snap();
    const totalRows = s.importRowCount;
    must(totalRows > 0, 'no rows loaded to filter');

    await clickPanel('.filter-pill[data-filter="standby"]');
    s = await snap();
    must(s.activeFilter === 'standby', 'Standby pill not active');
    must(s.importRowCount > 0, 'Standby filter showed no rows');
    must(s.importKinds.every((kind) => kind === 'standby'), 'Standby filter leaked kinds: ' + s.importKinds.join('/'));
    const standbyRows = s.importRowCount;

    await clickPanel('.filter-pill[data-filter="overtime"]');
    s = await snap();
    must(s.activeFilter === 'overtime', 'Overtime pill not active');
    must(s.importRowCount > 0, 'Overtime filter showed no rows');
    must(
      s.importKinds.every((kind) => kind === 'overtime' || kind === 'allowance'),
      'Overtime filter leaked kinds: ' + s.importKinds.join('/')
    );
    const overtimeRows = s.importRowCount;
    must(s.importChecked === overtimeRows, 'expected all filtered rows selected, got ' + s.importChecked + '/' + overtimeRows);

    // Uncheck select-all while filtered: only the visible rows must change.
    await clickPanel('#check-all');
    s = await snap();
    must(s.importChecked === 0, 'filtered rows still checked after clearing select-all');

    await clickPanel('.filter-pill[data-filter="all"]');
    s = await snap();
    must(s.activeFilter === 'all', 'All pill not active');
    must(s.importRowCount === totalRows, 'All filter row count mismatch');
    must(
      s.importChecked === totalRows - overtimeRows,
      'expected ' + (totalRows - overtimeRows) + ' still checked, got ' + s.importChecked
    );

    await clickPanel('.filter-pill[data-status="pending"]');
    s = await snap();
    must(s.activeStatus === 'pending', 'Pending pill not active');
    must(s.importStatuses.every((status) => status === 'pending'), 'Pending filter leaked: ' + s.importStatuses.join('/'));

    await clickPanel('.filter-pill[data-status="done"]');
    s = await snap();
    must(s.activeStatus === 'done', 'Added pill not active');
    must(
      s.importStatuses.every((status) => status === 'added'),
      'Added filter leaked statuses: ' + s.importStatuses.join('/')
    );

    await clickPanel('.filter-pill[data-status="error"]');
    s = await snap();
    must(s.activeStatus === 'error', 'Error pill not active');
    must(
      s.importStatuses.every((status) => status === 'error'),
      'Error filter leaked statuses: ' + s.importStatuses.join('/')
    );

    await clickPanel('.filter-pill[data-filter="all"]');
    s = await snap();
    must(s.activeFilter === 'all' && s.activeStatus === null, 'All did not clear both filters');
    must(s.importRowCount === totalRows, 'All row count mismatch after clearing');

    // Restore full selection for later steps.
    if (!s.checkAll) await clickPanel('#check-all');
    s = await snap();
    must(s.importChecked === totalRows, 'could not restore selection: ' + s.importChecked + '/' + totalRows);

    return (
      'filters ok: standby=' + standbyRows + ', overtime=' + overtimeRows + ', total=' + totalRows +
      ', select-all while filtered unchecked only ' + overtimeRows + ' row(s)'
    );
  });

  // ---------------------------------------------------------------------------
  // 7. Show processed toggle
  // ---------------------------------------------------------------------------

  await check('show_processed_toggle', async () => {
    const before = await snap();
    must(/^Show Processed \(\d+\)$/.test(before.processedButton) || /^Hide Processed \(\d+\)$/.test(before.processedButton), 'unexpected processed button: "' + before.processedButton + '"');

    await clickPanel('#btn-toggle-processed');
    let s = await snap();
    must(/^Hide Processed \(\d+\)$/.test(s.processedButton), 'Show Processed did not toggle on: "' + s.processedButton + '"');

    await clickPanel('#btn-toggle-processed');
    s = await snap();
    must(/^Show Processed \(\d+\)$/.test(s.processedButton), 'Show Processed did not toggle off: "' + s.processedButton + '"');
    return 'toggled on and off cleanly';
  });

  // ---------------------------------------------------------------------------
  // 8. Test 1 row
  // ---------------------------------------------------------------------------

  await checkWrite('test_1_row', async () => {
    await waitIdle(30000);

    // Make sure everything pending is selected and both filters are clear.
    const before = await selectAll();
    const keysBefore = await oracleKeysStrict();
    must(keysBefore !== null, 'table3::db missing before Test 1 row');

    const added = await withAttribution(keysBefore, 'test_1_row', async () => {
      await clickPanel('#btn-test-one');
      await until(
        'Added chip incremented',
        FX.rowPredicate,
        { added: (before.addedChip || 0) + 1, noFilling: true },
        { timeoutMs: 90000 }
      );
      // Attribute the row before the next assertion: a New-count mismatch must not lose the key.
      const recorded = await recordAdditions(keysBefore, 'test_1_row');
      await until(
        'Pane 2 New count incremented',
        FX.rowPredicate,
        { newCount: before.myhrNewCount + 1, noFilling: true },
        { timeoutMs: 60000 }
      );
      return recorded;
    });

    const addedRow = await inPage(() => {
      const sr = document.getElementById('duty-tracker-myhr-host').shadowRoot;
      const rows = Array.from(sr.querySelectorAll('#import-tbody tr'))
        .filter((tr) => tr.querySelector('td') && !tr.querySelector('td.empty'));
      const done = rows.filter((tr) => tr.querySelector('td.status-added'));
      const row = done[done.length - 1];
      return row ? row.children[1].textContent.trim() : null;
    });
    if (addedRow) run.lastAddedDate = addedRow;

    const after = await snap();
    must(after.addedChip === (before.addedChip || 0) + 1, 'Added count did not increment by 1');
    must(after.myhrNewCount === before.myhrNewCount + 1, 'Pane 2 New count did not increment by 1');
    return (
      'Added ' + before.addedChip + '->' + after.addedChip + ', Pane 2 New ' + before.myhrNewCount +
      '->' + after.myhrNewCount + ', new _afrrk=' + (added.join(',') || 'n/a') + ', date=' + (run.lastAddedDate || '?')
    );
  });

  // ---------------------------------------------------------------------------
  // 9. Mid-row Stop
  // ---------------------------------------------------------------------------

  await checkWrite('mid_row_stop', async () => {
    let s = await snap();
    await waitIdle(30000);
    s = await snap();
    const pending = s.importStatuses.filter((status) => status === 'pending').length;
    if (pending === 0) {
      return 'skipped: no pending rows remained after Test 1 row';
    }
    if (s.activeFilter !== 'all' || s.activeStatus !== null) {
      await clickPanel('.filter-pill[data-filter="all"]');
      s = await snap();
    }
    if (!s.checkAll) await clickPanel('#check-all');

    // Capture the exact starting keys so any row this fill stages is tracked for cleanup, even if
    // it finishes before Stop lands.
    const keysBeforeFill = await oracleKeysStrict();
    must(keysBeforeFill !== null, 'table3::db missing before the Stop test');
    const outcome = await withAttribution(keysBeforeFill, 'mid_row_stop', async () => {
      await clickPanel('#btn-fill-all');
      await sleep(1600);

      const runningNow = (await snap()).stopImportVisible;
      if (runningNow) {
        await clickPanel('#btn-stop-import');
      }

      await until(
        'stop settled',
        () => {
          const sr = document.getElementById('duty-tracker-myhr-host').shadowRoot;
          const stop = sr.querySelector('#btn-stop-import');
          const filling = sr.querySelector('#import-tbody tr.row-filling');
          return (!stop || window.getComputedStyle(stop).display === 'none') && !filling;
        },
        undefined,
        { timeoutMs: 30000 }
      );

      // The ADF dialog must be closed, not left half-filled.
      await until(
        'Manage Contributions dialog closed',
        () => {
          const el = document.querySelector('[id$=":AT3:_ATp:soc3::content"]');
          if (!el) return true;
          const style = window.getComputedStyle(el);
          const rect = el.getBoundingClientRect();
          return style.display === 'none' || rect.width === 0 || rect.height === 0;
        },
        undefined,
        { timeoutMs: 20000 }
      );

      const staged = await recordAdditions(keysBeforeFill, 'mid_row_stop');
      return { staged, runningNow };
    });
    const { staged, runningNow } = outcome;

    const finalSnap = await snap();
    must(!finalSnap.filling, 'a row is stuck in Filling...');
    must(!finalSnap.stopImportVisible, 'Stop button still visible when idle');

    if (!runningNow) {
      return (
        'inconclusive: Fill finished before Stop landed, so no pre-OK interruption was observed' +
        ' (idle state verified, ' + staged.length + ' added row(s) tracked for cleanup)'
      );
    }
    // Scope the assertion to the current Stop click: everything after the last "Stop requested;".
    // index-based, so the 250-line log cap cannot make an earlier run's line satisfy it.
    const stopMark = finalSnap.logText.lastIndexOf('Stop requested;');
    const stopLog = stopMark < 0 ? '' : finalSnap.logText.slice(stopMark);
    if (stopLog.includes('Stopped by user.')) {
      return (
        'Stopped mid-row; d2 closed, no stuck Filling row, log has "Stopped by user.", Stop hidden,' +
        ' ' + staged.length + ' added row(s) tracked for cleanup'
      );
    }
    // Stop can land after dialog OK: the current row then completes and the batch stops between
    // rows without the "Stopped by user." line. That is a missed cancellation window, not a fail.
    must(
      staged.length > 0,
      'Stop was requested while filling, yet no row completed and the log has no "Stopped by user."'
    );
    return (
      'inconclusive: Stop landed after dialog OK, so the row completed and the batch stopped' +
      ' between rows (' + staged.length + ' added row(s) tracked for cleanup)'
    );
  });

  // ---------------------------------------------------------------------------
  // 10. Pane 2 Edit + Escape
  // ---------------------------------------------------------------------------

  await checkWrite('pane2_edit_escape', async () => {
    await waitIdle(30000);
    const s = await snap();
    must(s.myhrRowCount > 0, 'Pane 2 has no New rows to edit');

    const clicked = await inPage(FX.clickRowAction, {
      tbody: '#myhr-tbody',
      action: '[data-act="edit"]',
      index: 0,
    });
    must(clicked && clicked.ok, 'Edit click failed: ' + (clicked ? clicked.reason : 'no result'));

    await until(
      'row detail dialog open',
      () => {
        const el = document.querySelector('[id$=":screenEntryValueDate::content"]');
        if (!el) return false;
        const rect = el.getBoundingClientRect();
        return window.getComputedStyle(el).display !== 'none' && rect.width > 0;
      },
      undefined,
      { timeoutMs: 20000 }
    );

    const pressed = await tools.browse.press({
      tab: tabId,
      selector: '[id$=":screenEntryValueDate::content"]',
      key: 'Escape',
    });
    must(pressed, 'Escape press returned nothing');

    await until(
      'row detail dialog closed',
      () => {
        const el = document.querySelector('[id$=":screenEntryValueDate::content"]');
        if (!el) return true;
        const rect = el.getBoundingClientRect();
        return window.getComputedStyle(el).display === 'none' || rect.width === 0;
      },
      undefined,
      { timeoutMs: 15000 }
    );

    const after = await snap();
    must(!after.filling, 'panel stuck filling after Escape');
    must(!after.errorBanner, 'error banner shown after Escape: ' + after.errorBanner);
    return 'opened newest Pane 2 row detail, closed with Escape, no error';
  });

  // ---------------------------------------------------------------------------
  // 11. Pane 2 Delete, verified against table3::db (ghost-row regression)
  // ---------------------------------------------------------------------------

  await checkWrite('pane2_delete_verified', async () => {
    await waitIdle(30000);
    const before = await snap();
    must(before.myhrRowCount > 0, 'Pane 2 has no New rows to delete');
    must(run.addedKeys.size > 0, 'no row was added during this run to delete');
    const keysBefore = await oracleKeysStrict();
    must(keysBefore !== null, 'table3::db missing before the Pane 2 delete test');

    // Strict: delete a row this run actually created, matched by its recorded _afrrk, never by
    // the date of whatever row happens to be last in Pane 2.
    const runCreated = keysBefore.filter((key) => run.addedKeys.has(key));
    must(
      runCreated.length > 0,
      'none of the _afrrk added during this run is still in table3::db: ' +
        Array.from(run.addedKeys).join(',')
    );
    const targetKey = String(runCreated[0]);

    // One in-page call matches the exact row and clicks its button, so the row cannot drift
    // between a lookup and a separate click.
    const clicked = await inPage(FX.deleteRowByAfrrk, { afrrk: targetKey });
    must(
      clicked && clicked.ok,
      'Delete click failed: ' + (clicked ? clicked.reason : 'no result')
    );

    try {
      await until(
        'Pane 2 count decremented',
        FX.rowPredicate,
        { newCount: before.myhrNewCount - 1, noFilling: true },
        { timeoutMs: 40000 }
      );
    } catch (err) {
      const failed = await snap();
      throw new Error(
        'Pane 2 count did not decrement; banner=' + (failed.errorBanner || 'none') + ' (' + err.message + ')'
      );
    }

    // A vanished table is not "the row was removed": the whole table3::db must still be there.
    const keysAfter = await oracleKeysStrict();
    must(keysAfter !== null, 'table3::db disappeared during the delete; removal is unconfirmed');
    const removed = diffKeys(keysBefore, keysAfter);
    must(keysAfter.length === keysBefore.length - 1, 'table3::db key count ' + keysBefore.length + '->' + keysAfter.length);
    must(removed.length === 1, 'expected exactly 1 removed _afrrk, got ' + removed.length);
    must(
      removed[0] === targetKey,
      'deleted _afrrk #' + removed[0] + ' is not the run-created row #' + targetKey
    );
    run.addedKeys.delete(targetKey);

    const after = await snap();
    must(after.myhrNewCount === before.myhrNewCount - 1, 'Pane 2 New count mismatch after delete');
    must(!after.errorBanner, 'delete reported an error: ' + after.errorBanner);
    return (
      'deleted _afrrk #' + removed[0] + ' (added this run); table3::db ' + keysBefore.length +
      '->' + keysAfter.length + ' rows, no ghost row'
    );
  });

  // ---------------------------------------------------------------------------
  // 12. Pane 1 Reset + single per-row Add
  // ---------------------------------------------------------------------------

  await checkWrite('pane1_reset_and_single_add', async () => {
    await waitIdle(30000);
    let s = await snap();
    if (s.activeFilter !== 'all' || s.activeStatus !== null) {
      await clickPanel('.filter-pill[data-filter="all"]');
      s = await snap();
    }

    // A run-created row still in MyHR would come back to Pending on Reset and could be staged a
    // second time by the per-row Add below. Clear every one of them first; leave
    // `cleanupAddedRows` out of this path, because that flag is off by default.
    if (run.unattributed.length > 0) {
      return (
        'skipped: rows staged by ' + run.unattributed.join(', ') +
        ' could not be attributed, so Reset and Add could duplicate one'
      );
    }
    const cleared = await deleteRunCreatedRows('pane1_reset');

    await clickPanel('#btn-reset');
    const reset = await until(
      'all rows Pending',
      FX.rowPredicate,
      { allPending: true, noAdded: true, added: 0 },
      { timeoutMs: 10000 }
    );
    must(reset, 'Reset did not return every row to Pending');
    s = await snap();
    must(s.addedChip === 0, 'Added chip not 0 after Reset');
    const totalRows = s.importRowCount;
    must(totalRows > 0, 'no rows available for per-row Add');

    const keysBefore = await oracleKeysStrict();
    must(keysBefore !== null, 'table3::db missing before the per-row Add');
    const before = s;

    const clicked = await inPage(FX.clickRowAction, {
      tbody: '#import-tbody',
      action: '[data-act="add-one"]',
      index: 0,
    });
    must(clicked && clicked.ok, 'per-row Add click failed: ' + (clicked ? clicked.reason : 'no result'));

    const added = await withAttribution(keysBefore, 'per_row_add', async () => {
      await until(
        'single row added',
        FX.rowPredicate,
        { added: 1, noFilling: true },
        { timeoutMs: 90000 }
      );
      const recorded = await recordAdditions(keysBefore, 'per_row_add');
      await until(
        'Pane 2 count after single add',
        FX.rowPredicate,
        { newCount: before.myhrNewCount + 1, noFilling: true },
        { timeoutMs: 60000 }
      );
      return recorded;
    });

    const date = await inPage(() => {
      const sr = document.getElementById('duty-tracker-myhr-host').shadowRoot;
      const row = Array.from(sr.querySelectorAll('#import-tbody tr')).find((tr) =>
        tr.querySelector('td.status-added')
      );
      return row ? row.children[1].textContent.trim() : null;
    });
    if (date) run.lastAddedDate = date;

    const after = await snap();
    must(after.addedChip === 1, 'expected exactly 1 added row, got ' + after.addedChip);
    must(after.myhrNewCount === before.myhrNewCount + 1, 'Pane 2 New count did not increment');
    return (
      'cleared ' + cleared.deleted + ' run-created row(s) before Reset -> all Pending, per-row Add -> 1 added, _afrrk=' +
      (added.join(',') || 'n/a') +
      (cleared.released ? '; released ' + cleared.released + ' Unconfirmed row(s)' : '')
    );
  });

  // ---------------------------------------------------------------------------
  // 13. Read hidden dates & hours (if enabled)
  // ---------------------------------------------------------------------------

  await checkWrite('read_hidden_if_unsynced', async () => {
    await waitIdle(60000);
    const s = await snap();
    if (s.syncDisabled || /^All details synced/.test(s.syncButtonText)) {
      return 'skipped: all details already synced, so Read hidden dates & hours was not exercised; reload the tab to test a cold-cache inspect';
    }

    await clickPanel('#btn-sync-details');
    try {
      await until(
        'details synced',
        () => {
          const sr = document.getElementById('duty-tracker-myhr-host').shadowRoot;
          const btn = sr.querySelector('#btn-sync-details');
          const filling = sr.querySelector('#import-tbody tr.row-filling');
          const hiddenDates = Array.from(sr.querySelectorAll('#myhr-tbody tr')).filter((tr) =>
            (tr.textContent || '').includes('Hidden')
          ).length;
          return Boolean(btn) && /^All details synced/.test(btn.textContent.trim()) && !filling &&
            hiddenDates === 0;
        },
        undefined,
        { timeoutMs: 180000 }
      );
    } catch (err) {
      const stuck = await snap();
      throw new Error(
        'inspect did not finish: button="' + stuck.syncButtonText + '", rows still hidden=' +
        stuck.myhrDates.filter((date) => date.includes('Hidden')).length + ' (' + err.message + ')'
      );
    }

    const after = await snap();
    must(!after.filling, 'panel stuck filling after Read hidden dates & hours');
    return 'synced hidden dates/hours for Pane 2 rows';
  });

  // ---------------------------------------------------------------------------
  // 14. Optional full fill. This runs before the final Paste JSON check on purpose: pasting
  // reloads the fixture as Pending, so filling afterwards would stage a row that Test 1 row /
  // Reset+Add already put in MyHR.
  // ---------------------------------------------------------------------------

  if (CONFIG.runFullFill === true) {
    await checkWrite('full_fill', async () => {
      await waitIdle(30000);
      let s = await snap();
      if (s.activeFilter !== 'all' || s.activeStatus !== null) {
        await clickPanel('.filter-pill[data-filter="all"]');
        s = await snap();
      }
      if (!s.checkAll) await clickPanel('#check-all');
      s = await snap();
      const pending = s.importStatuses.filter((status) => status === 'pending').length;
      if (pending === 0) return 'skipped: nothing to fill';

      const keysBefore = await oracleKeysStrict();
      must(keysBefore !== null, 'table3::db missing before the full fill');
      const added = await withAttribution(keysBefore, 'full_fill', async () => {
        await clickPanel('#btn-fill-all');
        await until(
          'all rows filled',
          FX.rowPredicate,
          { allPending: false, noFilling: true },
          { timeoutMs: 600000, intervalMs: 1000 }
        );

        const recorded = await recordAdditions(keysBefore, 'full_fill');
        const after = await snap();
        must(after.importStatuses.every((status) => status === 'added'), 'some rows are not Added: ' + after.importStatuses.join('/'));
        return recorded;
      });
      return 'filled ' + pending + ' row(s), _afrrk added: ' + (added.join(',') || 'n/a');
    });
  }

  // ---------------------------------------------------------------------------
  // 15. Paste JSON (display-only after the optional fill: no MyHR mutation follows it)
  // ---------------------------------------------------------------------------

  await check('paste_json', async () => {
    let s = await snap();
    if (!s.pasteVisible) await clickPanel('#btn-toggle-paste');
    const written = await inPage(FX.setPasteValue, JSON.stringify(FIXTURE));
    must(written, 'could not write the paste payload');
    await clickPanel('#btn-parse-json');
    // Same recovery as load_source: a stale Unconfirmed row must not make this gate unreachable.
    const released = await reconcileUnconfirmedRows('paste_json');
    await until(
      'fixture rows loaded',
      FX.rowPredicate,
      { rows: 4, allPending: true, dates: FIXTURE_DATES },
      { timeoutMs: 15000 }
    );

    s = await snap();
    must(s.importRowCount === 4, 'expected 4 pasted rows, got ' + s.importRowCount);
    must(s.addedChip === 0, 'pasted rows should start Pending, Added chip=' + s.addedChip);
    must(s.importKinds.filter((kind) => kind === 'standby').length === 2, 'expected 2 standby rows');
    must(s.importKinds.filter((kind) => kind === 'overtime').length === 1, 'expected 1 overtime row');
    must(s.importKinds.filter((kind) => kind === 'allowance').length === 1, 'expected 1 allowance row');
    return (
      'pasted 4 rows: 2 standby, 1 overtime, 1 allowance, all Pending' +
      (released ? '; released ' + released + ' Unconfirmed row(s)' : '')
    );
  });

  // ---------------------------------------------------------------------------
  // 16. Optional cleanup: delete only rows added during this run
  // ---------------------------------------------------------------------------

  if (CONFIG.cleanupAddedRows === true) {
    await checkWrite('cleanup', async () => {
      await waitIdle(60000);
      // An addition this run could not attribute cannot be cleaned safely, and must not be
      // reported as a clean MyHR either.
      must(
        run.unattributed.length === 0,
        'cleanup is incomplete: _afrrk additions from ' +
          run.unattributed.join(', ') +
          ' could not be attributed; inspect MyHR and reconcile the remaining rows by hand'
      );
      const deleted = await deleteRunCreatedRows('cleanup');
      return (
        'deleted ' + deleted.deleted + ' row(s) added during this run' +
        (deleted.released ? '; released ' + deleted.released + ' Unconfirmed row(s)' : '')
      );
    });
  }

  const passed = results.filter((r) => r.pass && !r.skipped).length;
  const failed = results.filter((r) => !r.pass).length;
  const skipped = results.filter((r) => r.skipped).length;

  return {
    tab: tabId,
    version: run.version,
    passed,
    failed,
    skipped,
    total: results.length,
    results,
  };
})();

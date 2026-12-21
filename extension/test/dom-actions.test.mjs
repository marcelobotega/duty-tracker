import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const EXT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');

globalThis.__DT_MYHR_TEST_MODE__ = true;
const content = require(resolve(EXT_DIR, 'content.js'));

const {
  deleteNativeRow,
  inspectNativeRowDetails,
  fillSingleRowInMyHr,
  closeOpenAdfDialogs,
  closeDeleteConfirmation,
  abortableSleep,
  classifyFillFailure,
  waitForAdfSync,
  __test,
} = content;

// ---------------------------------------------------------------------------
// Minimal fake DOM: just enough surface for the real ADF helpers in content.js.
// ---------------------------------------------------------------------------

function makeElement(id, overrides = {}) {
  const el = {
    id,
    isConnected: true,
    disabled: false,
    checked: false,
    value: '',
    attrs: {},
    clicks: 0,
    dispatched: [],
    dispatchedKeys: [],
    onClick: null,
    onDispatch: null,
    click() {
      this.clicks += 1;
      if (this.onClick) this.onClick(this);
    },
    dispatchEvent(event) {
      this.dispatched.push(event.type);
      this.dispatchedKeys.push(event.key);
      if (this.onDispatch) this.onDispatch(event);
      return true;
    },
    getBoundingClientRect() {
      return { width: 120, height: 24, top: 0, left: 0, bottom: 24, right: 120 };
    },
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null;
    },
    querySelector() {
      return null;
    },
    querySelectorAll() {
      return [];
    },
  };
  return Object.assign(el, overrides);
}

function makeRow(afrrk) {
  return makeElement(`row-${afrrk}`, { attrs: { _afrrk: String(afrrk) } });
}

function createContext(options = {}) {
  const ctx = {
    dialogOpen: false,
    popupOpen: false,
    rowKeys: new Set(options.rowKeys || ['12']),
    removeRowOnOk: options.removeRowOnOk !== false,
    rowRemovalDelayMs: options.rowRemovalDelayMs ?? 60,
    removeRowAfterReads: options.removeRowAfterReads ?? null,
    missingDbReads: options.missingDbReads ?? 0,
    missingDbAfterReads: options.missingDbAfterReads ?? null,
    keyReads: 0,
    hasCancelButton: options.hasCancelButton !== false,
  };

  ctx.db = makeElement('table3-db');
  // getNativeRowKeysStrict() maps over the rows and reads the _afrrk attribute.
  ctx.db.querySelectorAll = (selector) => {
    if (selector !== 'tr[_afrrk]') return [];
    // The confirmation poll reads this once per attempt. Optionally drop the row only after N
    // reads, so a test can prove the loop actually retries instead of checking once.
    ctx.keyReads += 1;
    if (ctx.removeRowAfterReads != null && ctx.keyReads >= ctx.removeRowAfterReads) {
      ctx.rowKeys.delete('12');
    }
    return [...ctx.rowKeys].map((key) => makeRow(key));
  };

  ctx.delLink = makeElement('table3-12-cil4', {
    onClick() {
      ctx.dialogOpen = true;
    },
  });

  ctx.okBtn = makeElement('d3-ok', {
    onClick() {
      ctx.dialogOpen = false;
      if (!ctx.removeRowOnOk) return;
      setTimeout(() => {
        ctx.rowKeys.delete('12');
      }, ctx.rowRemovalDelayMs);
    },
  });

  ctx.delRb = options.delRb === undefined ? makeElement('deleteRB-content') : options.delRb;

  ctx.dateInput = makeElement('screenEntryValueDate-content');
  ctx.numInput = makeElement('screenEntryValueNumber-content');
  ctx.editLink = makeElement('table3-12-cil1', {
    onClick() {
      ctx.popupOpen = true;
      ctx.dateInput.value = '2026-01-05';
      ctx.numInput.value = '8';
    },
  });
  ctx.cancelBtn = makeElement('d2-cancel', {
    onClick() {
      ctx.popupOpen = false;
    },
  });
  ctx.dateInput.onDispatch = (event) => {
    if (event.type === 'keydown' && event.key === 'Escape') ctx.popupOpen = false;
  };

  const resolvers = [
    [
      (selector) => selector.includes(':AT3:_ATp:table3::db'),
      () => {
        if (ctx.missingDbReads > 0) {
          ctx.missingDbReads -= 1;
          return null;
        }
        if (ctx.missingDbAfterReads != null && ctx.keyReads >= ctx.missingDbAfterReads) {
          return null;
        }
        return ctx.db;
      },
    ],
    [(selector) => selector.includes(':cil4'), () => ctx.delLink],
    [(selector) => selector.includes(':cil1'), () => ctx.editLink],
    [(selector) => selector.includes(':AT3:d3::ok'), () => (ctx.dialogOpen ? ctx.okBtn : null)],
    [(selector) => selector.includes(':AT3:deleteRB::content'), () => ctx.delRb],
    [
      (selector) => selector.includes(':screenEntryValueDate::content'),
      () => (ctx.popupOpen ? ctx.dateInput : null),
    ],
    [
      (selector) => selector.includes(':screenEntryValueNumber::content'),
      () => (ctx.popupOpen ? ctx.numInput : null),
    ],
    [
      (selector) => selector.includes(':AT3:_ATp:d2::cancel'),
      () => (ctx.hasCancelButton && ctx.popupOpen ? ctx.cancelBtn : null),
    ],
  ];

  ctx.document = {
    documentElement: makeElement('html'),
    body: makeElement('body'),
    getElementById() {
      return null;
    },
    querySelector(selector) {
      for (const [matches, resolveEl] of resolvers) {
        if (matches(selector)) return resolveEl();
      }
      return null;
    },
    querySelectorAll() {
      return [];
    },
  };

  const listeners = [];
  ctx.window = {
    location: { origin: 'https://myhr.test' },
    addEventListener(type, handler) {
      if (type === 'message') listeners.push(handler);
    },
    removeEventListener() {},
    getComputedStyle() {
      return { display: 'block', visibility: 'visible', opacity: '1' };
    },
    // Emulate the MAIN-world ADF bridge: reply to CHECK_ADF_SYNC synchronously
    // so checkAdfSynced() never waits for its 1500ms timeout.
    postMessage(message) {
      const reply = ctx.onBridgeMessage
        ? ctx.onBridgeMessage(message)
        : message && message.source === 'duty-tracker-ext' && message.type === 'CHECK_ADF_SYNC'
          ? { source: 'duty-tracker-adf', type: 'ADF_SYNC_REPLY', id: message.id, synced: true }
          : message;
      for (const handler of listeners) {
        handler({ source: ctx.window, origin: ctx.window.location.origin, data: reply });
      }
    },
  };

  return ctx;
}

function installGlobals(ctx) {
  globalThis.document = ctx.document;
  globalThis.window = ctx.window;
  content.installBridgeListener();
}

function removeGlobals() {
  delete globalThis.document;
  delete globalThis.window;
  __test.clearStop();
}

test.beforeEach(() => {
  globalThis.KeyboardEvent = class KeyboardEvent {
    constructor(type, init = {}) {
      this.type = type;
      Object.assign(this, init);
    }
  };
  globalThis.MouseEvent = class MouseEvent {
    constructor(type, init = {}) {
      this.type = type;
      Object.assign(this, init);
    }
  };
});

test.afterEach(() => {
  removeGlobals();
});

// ---------------------------------------------------------------------------
// deleteNativeRow
// ---------------------------------------------------------------------------

test('deleteNativeRow uses plain .click() on cil4 and d3::ok (no synthetic mouse events)', async (t) => {
  const ctx = createContext();
  installGlobals(ctx);
  const log = t.mock.fn();

  await deleteNativeRow('12', log, { confirmTimeoutMs: 1000, pollMs: 20 });

  assert.equal(ctx.delLink.clicks, 1, 'cil4 must be clicked exactly once');
  assert.deepEqual(ctx.delLink.dispatched, [], 'cil4 must not receive mousedown/mouseup');
  assert.equal(ctx.okBtn.clicks, 1, 'd3::ok must be clicked exactly once');
  assert.deepEqual(ctx.okBtn.dispatched, [], 'd3::ok must not receive mousedown/mouseup');
});

test('deleteNativeRow selects the delete radio when present, enabled and unchecked', async (t) => {
  const ctx = createContext();
  installGlobals(ctx);
  const log = t.mock.fn();

  await deleteNativeRow('12', log, { confirmTimeoutMs: 1000, pollMs: 20 });

  assert.equal(ctx.delRb.clicks, 1);
});

test('deleteNativeRow leaves an already checked delete radio alone', async (t) => {
  const ctx = createContext({ delRb: makeElement('deleteRB-content', { checked: true }) });
  installGlobals(ctx);

  await deleteNativeRow('12', t.mock.fn(), { confirmTimeoutMs: 1000, pollMs: 20 });

  assert.equal(ctx.delRb.clicks, 0);
});

test('deleteNativeRow leaves a disabled delete radio alone', async (t) => {
  const ctx = createContext({ delRb: makeElement('deleteRB-content', { disabled: true }) });
  installGlobals(ctx);

  await deleteNativeRow('12', t.mock.fn(), { confirmTimeoutMs: 1000, pollMs: 20 });

  assert.equal(ctx.delRb.clicks, 0);
});

test('deleteNativeRow works when the delete dialog has no radio', async (t) => {
  const ctx = createContext({ delRb: null });
  installGlobals(ctx);

  await deleteNativeRow('12', t.mock.fn(), { confirmTimeoutMs: 1000, pollMs: 20 });

  assert.equal(ctx.okBtn.clicks, 1);
});

test('deleteNativeRow logs success only after the row key disappears on a later poll', async (t) => {
  // Keep the row through the first confirmation read, then drop it: a "check once" regression
  // would fail here instead of passing on a row that was already gone before the first poll.
  const ctx = createContext({ removeRowOnOk: false, removeRowAfterReads: 2 });
  installGlobals(ctx);
  const messages = [];

  await deleteNativeRow('12', (msg) => messages.push(msg), {
    confirmTimeoutMs: 1000,
    pollMs: 20,
  });

  assert.ok(ctx.keyReads >= 2, 'the confirmation poll must read the table more than once');
  assert.ok(messages.includes('Deleting MyHR row #12...'));
  assert.equal(messages.at(-1), 'Deleted MyHR row #12.');
  assert.equal(ctx.rowKeys.has('12'), false);
});

test('deleteNativeRow throws when the row key stays in table3::db and never logs success', async (t) => {
  const ctx = createContext({ removeRowOnOk: false });
  installGlobals(ctx);
  const messages = [];

  await assert.rejects(
    () => deleteNativeRow('12', (msg) => messages.push(msg), { confirmTimeoutMs: 200, pollMs: 10 }),
    /MyHR row #12 was still present after delete/
  );

  assert.ok(messages.includes('Deleting MyHR row #12...'));
  assert.equal(
    messages.some((msg) => msg.startsWith('Deleted MyHR row')),
    false,
    'must not log a false success'
  );
  assert.equal(ctx.rowKeys.has('12'), true);
});

test('deleteNativeRow throws when the row delete link is missing', async () => {
  const ctx = createContext();
  installGlobals(ctx);
  ctx.document.querySelector = () => null;

  await assert.rejects(() => deleteNativeRow('12', () => {}), /Delete link for row #12 not found/);
});

test('deleteNativeRow fails instead of claiming success when table3::db is missing', async () => {
  const ctx = createContext();
  installGlobals(ctx);
  ctx.db = null;
  const messages = [];

  await assert.rejects(
    () => deleteNativeRow('12', (msg) => messages.push(msg), { confirmTimeoutMs: 200, pollMs: 10 }),
    /contributions table is unavailable/
  );

  assert.equal(
    messages.some((msg) => msg.startsWith('Deleted MyHR row')),
    false,
    'a missing table is unconfirmed, not a deletion'
  );
});

test('deleteNativeRow survives a transiently missing table and confirms the later removal', async () => {
  // The first poll sees no table (ADF refresh), later polls see it without the deleted key.
  const ctx = createContext({ removeRowOnOk: false, removeRowAfterReads: 2, missingDbReads: 1 });
  installGlobals(ctx);
  const messages = [];

  await deleteNativeRow('12', (msg) => messages.push(msg), {
    confirmTimeoutMs: 1000,
    pollMs: 20,
  });

  assert.equal(ctx.rowKeys.has('12'), false);
  assert.ok(ctx.keyReads >= 2, 'the poll must retry after the transient miss instead of throwing');
  assert.equal(messages.at(-1), 'Deleted MyHR row #12.');
});

test('deleteNativeRow reports an unavailable table when it vanishes before confirmation', async () => {
  // The table is present on the first poll and gone on every poll after it: that is a refresh
  // that never settled, not proof that the row was deleted.
  const ctx = createContext({ removeRowOnOk: false, missingDbAfterReads: 1 });
  installGlobals(ctx);

  await assert.rejects(
    () => deleteNativeRow('12', () => {}, { confirmTimeoutMs: 150, pollMs: 20 }),
    /contributions table is unavailable/
  );
});

test('fillSingleRowInMyHr refuses to snapshot a baseline without table3::db', async () => {
  const ctx = createContext();
  installGlobals(ctx);
  ctx.db = null;
  __test.clearStop();

  await assert.rejects(
    () =>
      fillSingleRowInMyHr(
        {
          myhrDate: '07-12-2026',
          plan: 'On Call Standby',
          optionLabel: 'Monday - Saturday',
          hours: '24.00',
        },
        () => {}
      ),
    /contributions table is unavailable/
  );

  assert.equal(ctx.okBtn.clicks, 0, 'no MyHR dialog interaction may happen without a baseline');
});

// ---------------------------------------------------------------------------
// closeOpenAdfDialogs
// ---------------------------------------------------------------------------

test('closeOpenAdfDialogs verifies that the dialog actually closed', async () => {
  const ctx = createContext();
  ctx.popupOpen = true;
  installGlobals(ctx);
  __test.clearStop();
  const messages = [];

  await closeOpenAdfDialogs((msg) => messages.push(msg), { closeTimeoutMs: 100 });

  assert.ok(messages.includes('Closed the half-filled MyHR dialog.'));
  assert.equal(ctx.popupOpen, false);
});

test('closeOpenAdfDialogs reports a dialog that refuses to close', async () => {
  const ctx = createContext();
  ctx.popupOpen = true;
  // The Cancel click no longer dismisses the popup: cleanup must not claim it closed.
  ctx.cancelBtn.onClick = null;
  installGlobals(ctx);
  __test.clearStop();
  const messages = [];

  await closeOpenAdfDialogs((msg) => messages.push(msg), { closeTimeoutMs: 100 });

  assert.equal(ctx.popupOpen, true);
  assert.ok(
    messages.some((msg) => msg.includes('still open')),
    'cleanup must say the dialog is still open instead of logging a false close'
  );
});

// ---------------------------------------------------------------------------
// closeDeleteConfirmation: Stop before Delete's OK must not leave d3 on screen
// ---------------------------------------------------------------------------

test('closeDeleteConfirmation closes the d3 confirmation without clicking OK', async () => {
  const ctx = createContext();
  ctx.dialogOpen = true;
  installGlobals(ctx);
  __test.clearStop();
  // Escape on the page dismisses the confirmation, as ADF does.
  ctx.document.body.onDispatch = (event) => {
    if (event.type === 'keydown' && event.key === 'Escape') ctx.dialogOpen = false;
  };

  const result = await closeDeleteConfirmation({ closeTimeoutMs: 500 });

  assert.equal(ctx.okBtn.clicks, 0, 'OK would confirm the delete the user stopped');
  assert.equal(ctx.dialogOpen, false);
  assert.deepEqual(result, { status: 'closed' }, 'a dialog that closed reports exactly that');
});

test('closeDeleteConfirmation tells the user when the confirmation stays open', async () => {
  const ctx = createContext();
  ctx.dialogOpen = true;
  installGlobals(ctx);
  __test.clearStop();
  // Nothing dismisses the dialog: the helper must not claim it closed.
  ctx.document.body.onDispatch = null;

  const result = await closeDeleteConfirmation({ closeTimeoutMs: 200 });

  assert.equal(ctx.okBtn.clicks, 0);
  assert.equal(ctx.dialogOpen, true);
  assert.equal(result.status, 'open');
  assert.match(result.warning, /still open/i);
});

test('closeDeleteConfirmation reports no dialog instead of a close', async () => {
  const ctx = createContext();
  installGlobals(ctx);
  __test.clearStop();

  const result = await closeDeleteConfirmation({ closeTimeoutMs: 200 });

  assert.deepEqual(result, { status: 'absent' });
  assert.equal(ctx.okBtn.clicks, 0);
});

test('closeDeleteConfirmation catches a confirmation that opens after Stop', async () => {
  const ctx = createContext();
  installGlobals(ctx);
  __test.clearStop();
  // Escape dismisses the confirmation once ADF has opened it, as it does in MyHR.
  ctx.document.body.onDispatch = (event) => {
    if (event.type === 'keydown' && event.key === 'Escape') ctx.dialogOpen = false;
  };
  // Nothing is on screen when cleanup starts: ADF opens the confirmation during the re-check.
  ctx.onBridgeMessage = (message) => {
    if (!message || message.type !== 'CHECK_ADF_SYNC') return message;
    ctx.dialogOpen = true;
    return { source: 'duty-tracker-adf', type: 'ADF_SYNC_REPLY', id: message.id, synced: true };
  };

  const result = await closeDeleteConfirmation({ closeTimeoutMs: 500, lateSyncTimeoutMs: 2000 });

  assert.deepEqual(result, { status: 'closed' });
  assert.equal(ctx.dialogOpen, false);
  assert.equal(ctx.okBtn.clicks, 0, 'a late confirmation must never be confirmed');
});

// ---------------------------------------------------------------------------
// inspectNativeRowDetails
// ---------------------------------------------------------------------------

test('inspectNativeRowDetails reads hidden date and hours via plain .click()', async (t) => {
  const ctx = createContext();
  installGlobals(ctx);
  const messages = [];

  const result = await inspectNativeRowDetails('12', (msg) => messages.push(msg));

  assert.equal(ctx.editLink.clicks, 1);
  assert.deepEqual(ctx.editLink.dispatched, [], 'cil1 must not receive mousedown/mouseup');
  assert.deepEqual(result, { dutyDate: '05-01-2026', hours: '8.00' });
  assert.ok(messages.includes('Read row #12: date=05-01-2026, hours=8.00'));
});

test('inspectNativeRowDetails dismisses a popup that only exposes Escape', async (t) => {
  const ctx = createContext({ hasCancelButton: false });
  installGlobals(ctx);

  const result = await inspectNativeRowDetails('12', () => {});

  assert.deepEqual(result, { dutyDate: '05-01-2026', hours: '8.00' });
  assert.deepEqual(ctx.dateInput.dispatched, ['keydown', 'keyup']);
  assert.deepEqual(ctx.dateInput.dispatchedKeys, ['Escape', 'Escape']);
  assert.equal(ctx.popupOpen, false);
});

test('inspectNativeRowDetails throws when the update link is missing', async () => {
  const ctx = createContext();
  installGlobals(ctx);
  ctx.document.querySelector = () => null;

  await assert.rejects(() => inspectNativeRowDetails('12', () => {}), /Update link for row #12 not found/);
});

test('inspectNativeRowDetails stops the batch when the detail popup refuses to close', async () => {
  const ctx = createContext();
  // Cancel does nothing and Escape is ignored: the popup stays on screen.
  ctx.cancelBtn.onClick = null;
  ctx.dateInput.onDispatch = null;
  installGlobals(ctx);

  await assert.rejects(
    () => inspectNativeRowDetails('12', () => {}, { closeTimeoutMs: 100 }),
    /detail popup is still open/
  );
  assert.equal(ctx.popupOpen, true);
  assert.equal(
    __test.stopChecksEnabled(),
    true,
    'the runner must not inherit disabled Stop checks from the cleanup phase'
  );
});

test('inspectNativeRowDetails reports an ADF sync failure without blaming the closed popup', async () => {
  const ctx = createContext();
  // ADF tears the popup down a moment after Cancel, so cleanup still has to wait for it.
  ctx.cancelBtn.onClick = () => {
    setTimeout(() => {
      ctx.popupOpen = false;
    }, 20);
  };
  installGlobals(ctx);
  const messages = [];
  // The popup closes on Cancel, then the bridge goes quiet: only the post-close sync wait fails,
  // so the read must finish and keep the failure as a note instead of "popup is still open".
  let syncChecks = 0;
  ctx.onBridgeMessage = (message) => {
    if (!message || message.type !== 'CHECK_ADF_SYNC') return message;
    syncChecks += 1;
    if (syncChecks <= 2) {
      return { source: 'duty-tracker-adf', type: 'ADF_SYNC_REPLY', id: message.id, synced: true };
    }
    return {
      source: 'duty-tracker-adf',
      type: 'ADF_SYNC_REPLY',
      id: message.id,
      synced: false,
      unavailable: true,
    };
  };

  const result = await inspectNativeRowDetails('12', (msg) => messages.push(msg));

  assert.deepEqual(
    result,
    { dutyDate: '05-01-2026', hours: '8.00' },
    'a sync failure after the popup closed must not abort the batch'
  );
  assert.equal(ctx.popupOpen, false);
  assert.ok(
    messages.some((msg) => /^Row #12 read note: .*bridge is unavailable/.test(msg)),
    'the sync failure is logged as a note: ' + messages.join(' | ')
  );
  assert.equal(
    messages.some((msg) => /popup is still open/i.test(msg)),
    false,
    'a popup that closed must never be reported as still open'
  );
});

test('closeOpenAdfDialogs still looks for a late dialog when the sync wait fails', async () => {
  const ctx = createContext();
  installGlobals(ctx);
  __test.clearStop();
  const messages = [];
  // The bridge reports itself unavailable, so waitForAdfSync rejects, and ADF opens the entry
  // dialog during that wait. The late-dialog check must run anyway.
  ctx.onBridgeMessage = (message) => {
    if (!message || message.type !== 'CHECK_ADF_SYNC') return message;
    ctx.popupOpen = true;
    return { source: 'duty-tracker-adf', type: 'ADF_SYNC_REPLY', id: message.id, synced: false, unavailable: true };
  };

  await closeOpenAdfDialogs((msg) => messages.push(msg), { closeTimeoutMs: 500 });

  assert.ok(
    messages.some((msg) => msg.includes('bridge is unavailable')),
    'the sync failure is still reported: ' + messages.join(' | ')
  );
  assert.ok(
    messages.includes('Closed a dialog that opened during Stop cleanup.'),
    'a dialog that opened during the failed sync wait must still be dismissed: ' + messages.join(' | ')
  );
  assert.equal(ctx.popupOpen, false);
});

// ---------------------------------------------------------------------------
// Abort-aware Stop behaviour
// ---------------------------------------------------------------------------

test('beginMyhrOperation clears a Stop requested during a previous operation', () => {
  __test.requestStop();
  assert.equal(__test.isStopRequested(), true);

  // Delete and Fill both start here, so a stale flag can never abort the next operation.
  __test.beginMyhrOperation();

  assert.equal(__test.isStopRequested(), false);
  assert.equal(__test.stopChecksEnabled(), true);
});

test('waitForAdfSync stops waiting when Stop cancels the pending bridge wait', async () => {
  const ctx = createContext();
  installGlobals(ctx);
  __test.clearStop();
  // A mute bridge holds every check for the full 1500 ms reply timeout.
  ctx.window.postMessage = () => {};

  const started = Date.now();
  const pending = waitForAdfSync(20000);
  // Let the first bridge check start (waitForAdfSync sleeps 120 ms first), then Stop.
  await new Promise((resolve) => setTimeout(resolve, 200));
  __test.requestStop();

  await assert.rejects(pending, (err) => err && err.name === 'STOP_ABORT');
  const elapsed = Date.now() - started;
  assert.ok(
    elapsed < 1000,
    'Stop must cancel the bridge wait instead of awaiting its reply timeout (took ' + elapsed + 'ms)'
  );
});

test('classifyFillFailure separates stop, post-OK unconfirmed and ordinary failures', () => {
  const stop = new Error('Stopped by user');
  stop.name = 'STOP_ABORT';
  const unconfirmed = new Error('MyHR did not confirm a new row');
  unconfirmed.unconfirmed = true;

  assert.equal(classifyFillFailure(stop), 'stop');
  assert.equal(classifyFillFailure(unconfirmed), 'unconfirmed');
  assert.equal(classifyFillFailure(new Error('dialog missing')), 'error');
});

test('abortableSleep rejects immediately once Stop is requested', async () => {
  __test.requestStop();
  assert.equal(__test.isStopRequested(), true);

  await assert.rejects(() => abortableSleep(5000), (err) => {
    assert.equal(err.name, 'STOP_ABORT');
    assert.equal(err.message, 'Stopped by user');
    return true;
  });
});

test('abortableSleep resolves normally when Stop is not requested', async () => {
  await abortableSleep(1);
  assert.equal(__test.isStopRequested(), false);
});

test('inspectNativeRowDetails aborts before touching cil1', async () => {
  const ctx = createContext();
  installGlobals(ctx);
  __test.requestStop();

  await assert.rejects(
    () => inspectNativeRowDetails('12', () => {}),
    (err) => err.name === 'STOP_ABORT'
  );

  assert.equal(ctx.editLink.clicks, 0, 'no ADF interaction may happen after Stop');
});

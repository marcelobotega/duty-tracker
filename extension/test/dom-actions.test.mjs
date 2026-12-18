import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const EXT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');

globalThis.__DT_MYHR_TEST_MODE__ = true;
const content = require(resolve(EXT_DIR, 'content.js'));

const { deleteNativeRow, inspectNativeRowDetails, abortableSleep, __test } = content;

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
    onClick: null,
    onDispatch: null,
    click() {
      this.clicks += 1;
      if (this.onClick) this.onClick(this);
    },
    dispatchEvent(event) {
      this.dispatched.push(event.type);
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
    hasCancelButton: options.hasCancelButton !== false,
  };

  ctx.db = makeElement('table3-db');
  // getNativeRowKeys() maps over the rows and reads the _afrrk attribute.
  ctx.db.querySelectorAll = (selector) => {
    if (selector !== 'tr[_afrrk]') return [];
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
    if (event.type === 'keydown') ctx.popupOpen = false;
  };

  const resolvers = [
    [(selector) => selector.includes(':AT3:_ATp:table3::db'), () => ctx.db],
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
      () => (ctx.hasCancelButton ? ctx.cancelBtn : null),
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
      const reply =
        message && message.source === 'duty-tracker-ext' && message.type === 'CHECK_ADF_SYNC'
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

test('deleteNativeRow logs success only after the row key disappears', async (t) => {
  const ctx = createContext();
  installGlobals(ctx);
  const messages = [];

  await deleteNativeRow('12', (msg) => messages.push(msg), {
    confirmTimeoutMs: 1000,
    pollMs: 20,
  });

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
  assert.ok(ctx.dateInput.dispatched.includes('keydown'));
  assert.ok(ctx.dateInput.dispatched.includes('keyup'));
  assert.equal(ctx.popupOpen, false);
});

test('inspectNativeRowDetails throws when the update link is missing', async () => {
  const ctx = createContext();
  installGlobals(ctx);
  ctx.document.querySelector = () => null;

  await assert.rejects(() => inspectNativeRowDetails('12', () => {}), /Update link for row #12 not found/);
});

// ---------------------------------------------------------------------------
// Abort-aware Stop behaviour
// ---------------------------------------------------------------------------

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

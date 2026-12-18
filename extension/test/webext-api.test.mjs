import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const EXT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');

globalThis.__DT_MYHR_TEST_MODE__ = true;
const content = require(resolve(EXT_DIR, 'content.js'));

const { getExtensionApi, readStorageKey, writeStorageValues, getExtensionVersion } = content;

// ---------------------------------------------------------------------------
// The helpers read the WebExtension global at call time, so each test installs
// its own fake runtime and removes it afterwards.
// ---------------------------------------------------------------------------

const SETUP_KEYS = ['browser', 'chrome'];

function installRuntime(globals) {
  for (const key of SETUP_KEYS) {
    if (globals[key] === undefined) {
      delete globalThis[key];
    } else {
      globalThis[key] = globals[key];
    }
  }
}

function clearRuntime() {
  for (const key of SETUP_KEYS) delete globalThis[key];
}

function captureWarnings() {
  const original = console.warn;
  const warnings = [];
  console.warn = (...args) => warnings.push(args);
  return {
    warnings,
    restore() {
      console.warn = original;
    },
  };
}

function storageApi({ get, set }) {
  return { storage: { local: { get, set } } };
}

// ---------------------------------------------------------------------------
// getExtensionApi
// ---------------------------------------------------------------------------

test('getExtensionApi returns null outside a WebExtension page', () => {
  clearRuntime();
  assert.equal(getExtensionApi(), null);
});

test('getExtensionApi prefers the promise-based browser namespace', () => {
  const browser = { runtime: { id: 'firefox' } };
  const chrome = { runtime: { id: 'chromium' } };
  installRuntime({ browser, chrome });
  assert.equal(getExtensionApi(), browser);
  clearRuntime();
});

test('getExtensionApi falls back to chrome when browser is absent', () => {
  const chrome = { runtime: { id: 'chromium' } };
  installRuntime({ chrome });
  assert.equal(getExtensionApi(), chrome);
  clearRuntime();
});

// ---------------------------------------------------------------------------
// readStorageKey: promise-based browser.storage.local
// ---------------------------------------------------------------------------

test('readStorageKey resolves the value from promise-based browser.storage.local', async () => {
  const calls = [];
  installRuntime({
    browser: storageApi({
      get: async (keys) => {
        calls.push(keys);
        return { dutyTrackerHideNative: true, other: 'ignored' };
      },
    }),
  });

  assert.equal(await readStorageKey('dutyTrackerHideNative'), true);
  assert.deepEqual(calls, [['dutyTrackerHideNative']], 'the key is requested as an array');
  clearRuntime();
});

test('readStorageKey resolves undefined for a missing key', async () => {
  installRuntime({ browser: storageApi({ get: async () => ({}) }) });
  assert.equal(await readStorageKey('dutyTrackerHideNative'), undefined);
  clearRuntime();
});

test('readStorageKey swallows a rejected promise and warns', async () => {
  const { warnings, restore } = captureWarnings();
  installRuntime({
    browser: storageApi({
      get: async () => {
        throw new Error('storage unavailable');
      },
    }),
  });

  assert.equal(await readStorageKey('dutyTrackerHideNative'), undefined);
  restore();
  assert.equal(warnings.length, 1, 'the failure is reported once');
  assert.match(String(warnings[0][0]), /reading storage key/);
  clearRuntime();
});

// ---------------------------------------------------------------------------
// readStorageKey: callback-based chrome.storage.local
// ---------------------------------------------------------------------------

test('readStorageKey supports callback-style chrome.storage.local.get', async () => {
  const calls = [];
  const runtime = { id: 'chromium', lastError: undefined };
  installRuntime({
    chrome: {
      runtime,
      ...storageApi({
        // Callback-only build: no callback means no result and no promise.
        get(keys, callback) {
          calls.push({ keys, hasCallback: typeof callback === 'function' });
          if (typeof callback !== 'function') return undefined;
          callback({ dutyTrackerHideNative: false });
          return undefined;
        },
      }),
    },
  });

  assert.equal(await readStorageKey('dutyTrackerHideNative'), false);
  assert.deepEqual(calls, [{ keys: ['dutyTrackerHideNative'], hasCallback: true }]);
  clearRuntime();
});

test('readStorageKey resolves undefined when chrome reports runtime.lastError', async () => {
  const { warnings, restore } = captureWarnings();
  const runtime = { id: 'chromium', lastError: undefined };
  installRuntime({
    chrome: {
      runtime,
      storage: {
        local: {
          get(keys, callback) {
            if (typeof callback !== 'function') return undefined;
            runtime.lastError = { message: 'blocked by policy' };
            callback(undefined);
            return undefined;
          },
        },
      },
    },
  });

  assert.equal(await readStorageKey('dutyTrackerHideNative'), undefined);
  restore();
  assert.equal(warnings.length, 1);
  assert.match(String(warnings[0][1].message), /blocked by policy/);
  runtime.lastError = undefined;
  clearRuntime();
});

test('readStorageKey resolves undefined when the extension API is missing', async () => {
  const { warnings, restore } = captureWarnings();
  clearRuntime();
  assert.equal(await readStorageKey('dutyTrackerHideNative'), undefined);
  restore();
  assert.equal(warnings.length, 1, 'a missing storage API is logged, not thrown');
});

test('readStorageKey also works when async chrome.storage.local.get returns a promise', async () => {
  // Chromium MV3 returns a promise when no callback is passed, so the helper
  // must not depend on runtime.lastError being the only success channel.
  installRuntime({
    chrome: {
      runtime: { id: 'chromium' },
      ...storageApi({ get: async () => ({ dutyTrackerHideNative: true }) }),
    },
  });

  assert.equal(await readStorageKey('dutyTrackerHideNative'), true);
  clearRuntime();
});

// ---------------------------------------------------------------------------
// writeStorageValues
// ---------------------------------------------------------------------------

test('writeStorageValues resolves true for promise-based browser.storage.local.set', async () => {
  let written = null;
  installRuntime({
    browser: storageApi({
      set: async (values) => {
        written = values;
      },
    }),
  });

  assert.equal(await writeStorageValues({ dutyTrackerHideNative: true }), true);
  assert.deepEqual(written, { dutyTrackerHideNative: true });
  clearRuntime();
});

test('writeStorageValues resolves false when the write rejects', async () => {
  const { warnings, restore } = captureWarnings();
  installRuntime({
    browser: storageApi({
      set: async () => {
        throw new Error('quota exceeded');
      },
    }),
  });

  assert.equal(await writeStorageValues({ dutyTrackerHideNative: true }), false);
  restore();
  assert.equal(warnings.length, 1);
  assert.match(String(warnings[0][0]), /writing extension storage/);
  clearRuntime();
});

test('writeStorageValues supports callback-style chrome.storage.local.set', async () => {
  let written = null;
  installRuntime({
    chrome: {
      runtime: { id: 'chromium', lastError: undefined },
      storage: {
        local: {
          set(values, callback) {
            written = values;
            if (typeof callback !== 'function') return undefined;
            callback();
            return undefined;
          },
        },
      },
    },
  });

  assert.equal(await writeStorageValues({ dutyTrackerHideNative: true }), true);
  assert.deepEqual(written, { dutyTrackerHideNative: true });
  clearRuntime();
});

test('writeStorageValues resolves false on chrome runtime.lastError', async () => {
  const { warnings, restore } = captureWarnings();
  const runtime = { id: 'chromium', lastError: undefined };
  installRuntime({
    chrome: {
      runtime,
      storage: {
        local: {
          set(values, callback) {
            if (typeof callback !== 'function') return undefined;
            runtime.lastError = { message: 'write blocked' };
            callback();
            return undefined;
          },
        },
      },
    },
  });

  assert.equal(await writeStorageValues({ dutyTrackerHideNative: true }), false);
  restore();
  assert.equal(warnings.length, 1);
  runtime.lastError = undefined;
  clearRuntime();
});

test('writeStorageValues resolves false when storage is unavailable', async () => {
  const { warnings, restore } = captureWarnings();
  clearRuntime();
  assert.equal(await writeStorageValues({ dutyTrackerHideNative: true }), false);
  restore();
  assert.equal(warnings.length, 1);
});

test('writeStorageValues survives a throwing storage API', async () => {
  const { warnings, restore } = captureWarnings();
  installRuntime({
    browser: storageApi({
      set() {
        throw new Error('API removed');
      },
    }),
  });

  assert.equal(await writeStorageValues({ dutyTrackerHideNative: true }), false);
  restore();
  assert.equal(warnings.length, 1);
  clearRuntime();
});

// ---------------------------------------------------------------------------
// getExtensionVersion
// ---------------------------------------------------------------------------

test('getExtensionVersion reads the manifest from either namespace', () => {
  installRuntime({ browser: { runtime: { getManifest: () => ({ version: '0.4.0' }) } } });
  assert.equal(getExtensionVersion(), '0.4.0');

  installRuntime({
    browser: undefined,
    chrome: { runtime: { getManifest: () => ({ version: '0.4.0' }) } },
  });
  assert.equal(getExtensionVersion(), '0.4.0');
  clearRuntime();
});

test('getExtensionVersion degrades to 0.0.0 when the runtime is gone', () => {
  clearRuntime();
  assert.equal(getExtensionVersion(), '0.0.0');

  installRuntime({
    browser: {
      runtime: {
        getManifest() {
          throw new Error('no manifest');
        },
      },
    },
  });
  assert.equal(getExtensionVersion(), '0.0.0');
  clearRuntime();
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const TEST_DIR = dirname(fileURLToPath(import.meta.url));
const EXT_DIR = resolve(TEST_DIR, '..');
const MANIFEST_PATH = join(EXT_DIR, 'manifest.json');

function readManifest() {
  return JSON.parse(readFileSync(MANIFEST_PATH, 'utf8'));
}

test('manifest.json is valid JSON with manifest_version 3', () => {
  const manifest = readManifest();
  assert.equal(manifest.manifest_version, 3);
  assert.equal(typeof manifest.name, 'string');
  assert.ok(manifest.name.length > 0, 'name must not be empty');
});

test('manifest.json version is 0.4.0', () => {
  const { version } = readManifest();
  assert.match(version, /^\d+\.\d+\.\d+$/, `version "${version}" is not semver X.Y.Z`);
  assert.equal(version, '0.4.0');
});

test('manifest.json requests storage and clipboardRead permissions', () => {
  const { permissions } = readManifest();
  assert.ok(Array.isArray(permissions), 'permissions must be an array');
  assert.ok(permissions.includes('storage'), 'storage is needed for UI preferences');
  assert.ok(permissions.includes('clipboardRead'), 'clipboardRead powers Paste Clipboard');
});

test('manifest.json carries the Firefox gecko settings', () => {
  const manifest = readManifest();
  const gecko = manifest.browser_specific_settings && manifest.browser_specific_settings.gecko;
  assert.ok(gecko, 'browser_specific_settings.gecko is required to install in Firefox');
  assert.equal(gecko.id, 'duty-tracker-myhr@marcelorodrigo.dev');
  assert.equal(gecko.strict_min_version, '128.0');
});

test('manifest.json declares no background service worker', () => {
  const manifest = readManifest();
  assert.equal(manifest.background, undefined, 'the backend service worker is gone in v0.4.0');
  assert.equal(
    existsSync(join(EXT_DIR, 'background.js')),
    false,
    'background.js must not be shipped: the extension makes no HTTP requests'
  );
});

test('manifest.json keeps no localhost host permissions', () => {
  const manifest = readManifest();
  const patterns = manifest.host_permissions || [];
  assert.equal(
    patterns.some((pattern) => /(^|:\/\/)(localhost|127\.0\.0\.1)(:|\/)/.test(pattern)),
    false,
    `no local backend permission may remain: ${patterns.join(', ')}`
  );
});

test('every content script js/css file exists on disk', () => {
  const manifest = readManifest();
  assert.ok(Array.isArray(manifest.content_scripts));
  assert.ok(manifest.content_scripts.length > 0);

  for (const [index, entry] of manifest.content_scripts.entries()) {
    assert.ok(Array.isArray(entry.matches) && entry.matches.length > 0, `entry ${index} has no matches`);
    assert.ok(Array.isArray(entry.js) && entry.js.length > 0, `entry ${index} has no js files`);

    for (const file of entry.js || []) {
      const full = join(EXT_DIR, file);
      assert.ok(existsSync(full), `content_scripts[${index}] js missing: ${file}`);
    }
    for (const file of entry.css || []) {
      const full = join(EXT_DIR, file);
      assert.ok(existsSync(full), `content_scripts[${index}] css missing: ${file}`);
    }
  }

  assert.ok(existsSync(join(EXT_DIR, 'styles.css')), 'styles.css must exist');
});

test('every file referenced with host permissions is a valid match pattern', () => {
  const manifest = readManifest();
  const patterns = manifest.host_permissions || [];
  for (const pattern of patterns) {
    assert.match(pattern, /^https?:\/\/[^/]+\/\*$/, `suspicious host permission: ${pattern}`);
  }
});

test('node --check passes for every .js file in extension/', () => {
  const jsFiles = readdirSync(EXT_DIR, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.js'))
    .map((entry) => join(EXT_DIR, entry.name))
    .sort();

  assert.ok(jsFiles.length >= 2, `expected at least 2 js files, found ${jsFiles.length}`);

  for (const file of jsFiles) {
    const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
    assert.equal(
      result.status,
      0,
      `node --check failed for ${file}:\n${result.stderr || result.stdout}`
    );
  }
});

test('content.js and adf-bridge.js are wired as expected', () => {
  const manifest = readManifest();
  const allJs = manifest.content_scripts.flatMap((entry) => entry.js);
  assert.ok(allJs.includes('content.js'), 'content.js must be a content script');
  assert.ok(allJs.includes('adf-bridge.js'), 'adf-bridge.js must be a content script');

  const mainWorldEntry = manifest.content_scripts.find((entry) => entry.world === 'MAIN');
  assert.ok(mainWorldEntry, 'adf-bridge must run in the MAIN world');
  assert.deepEqual(mainWorldEntry.js, ['adf-bridge.js']);

  const isolatedEntry = manifest.content_scripts.find((entry) => entry.js?.includes('content.js'));
  assert.notEqual(isolatedEntry.world, 'MAIN', 'content.js must stay in the isolated world');
  assert.deepEqual(isolatedEntry.css, ['styles.css']);
});

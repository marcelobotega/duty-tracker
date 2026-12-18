import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const TEST_DIR = dirname(fileURLToPath(import.meta.url));
const EXT_DIR = resolve(TEST_DIR, '..');
const BUILD_SH = join(EXT_DIR, 'safari', 'build.sh');

function bash(args) {
  return spawnSync('bash', args, { encoding: 'utf8' });
}

// These checks stay platform-neutral: the macOS-only parts (xcrun, xcodebuild) sit behind the
// argument parsing, so `--help` and `bash -n` run as is on the Linux CI runner.
test('safari/build.sh exists and is executable', () => {
  assert.ok(existsSync(BUILD_SH), 'extension/safari/build.sh must exist');
  const mode = statSync(BUILD_SH).mode;
  assert.ok((mode & 0o111) !== 0, `safari/build.sh must be executable, mode is ${mode.toString(8)}`);
});

test('safari/build.sh starts with a bash shebang and strict mode', () => {
  const [shebang, ...rest] = readFileSync(BUILD_SH, 'utf8').split('\n');
  assert.equal(shebang, '#!/usr/bin/env bash');
  assert.match(rest.join('\n'), /^set -euo pipefail$/m, 'strict mode must be set');
});

test('safari/build.sh passes bash -n', () => {
  const result = bash(['-n', BUILD_SH]);
  assert.equal(result.status, 0, `bash -n failed:\n${result.stderr || result.stdout}`);
});

test('safari/build.sh --help exits 0 with usage output', () => {
  const result = bash([BUILD_SH, '--help']);
  assert.equal(result.status, 0, `--help failed:\n${result.stderr || result.stdout}`);

  const output = `${result.stdout}${result.stderr}`;
  assert.match(output, /^Usage:/m, 'usage must start with a Usage: line');
  for (const option of ['--out', '--build', '--open', '--help']) {
    assert.ok(output.includes(option), `usage must document ${option}`);
  }
  assert.ok(
    output.includes('safari-web-extension-converter'),
    'usage must name the converter the script drives'
  );
  assert.ok(output.includes('extension/safari/dist'), 'usage must state the default output directory');
});

test('safari/build.sh stages only the runtime extension files', () => {
  const source = readFileSync(BUILD_SH, 'utf8');
  const runtimeLine = source.split('\n').find((line) => line.startsWith('RUNTIME_FILES='));
  assert.ok(runtimeLine, 'RUNTIME_FILES must be declared');

  for (const file of ['manifest.json', 'content.js', 'adf-bridge.js', 'styles.css']) {
    assert.ok(runtimeLine.includes(file), `RUNTIME_FILES must include ${file}`);
  }
  for (const excluded of ['test', 'e2e', 'README']) {
    assert.ok(!runtimeLine.includes(excluded), `RUNTIME_FILES must not include ${excluded}`);
  }

  assert.ok(
    source.includes('xcrun safari-web-extension-converter'),
    'the script must call the converter through xcrun'
  );
  assert.ok(source.includes('--macos-only'), 'the generated project must be macOS only');
  assert.ok(source.includes('--copy-resources'), 'the project must embed a copy of the extension');
});

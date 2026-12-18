import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  findApplicationBundle,
  replacementScript,
  shellQuote,
  stageUpdateArchive,
  unpackArchive,
  writeReplacementScript
} from '../../../src/main/updater/install'

const directories: string[] = []

function temporaryDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), 'duty-tracker-install-test-'))

  directories.push(directory)

  return directory
}

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true })
  }
})

describe('unpacking an update', () => {
  it('uses ditto rather than unzip, because unzip breaks the bundle signature', async () => {
    const run = vi.fn(async () => {})

    await unpackArchive('/tmp/update.zip', '/tmp/out', run)

    expect(run).toHaveBeenCalledWith('ditto', ['-x', '-k', '/tmp/update.zip', '/tmp/out'])
  })

  it('writes the archive, unpacks it with ditto and answers the one bundle it contains', async () => {
    const directory = temporaryDirectory()
    const run = vi.fn(async (_command: string, args: readonly string[]) => {
      // What `ditto` would have produced.
      mkdirSync(join(args[3] as string, 'Duty Tracker.app'), { recursive: true })
    })

    const bundle = await stageUpdateArchive(new Uint8Array([1, 2, 3]), directory, run)

    expect(bundle).toBe(join(directory, 'unpacked', 'Duty Tracker.app'))
    expect(readFileSync(join(directory, 'update.zip'))).toEqual(Buffer.from([1, 2, 3]))
    expect(run).toHaveBeenCalledWith('ditto', [
      '-x',
      '-k',
      join(directory, 'update.zip'),
      join(directory, 'unpacked')
    ])
  })

  it('refuses an archive with no bundle, or with two, instead of guessing which to install', () => {
    const empty = temporaryDirectory()

    expect(() => findApplicationBundle(empty)).toThrow('found 0')

    mkdirSync(join(empty, 'One.app'))
    mkdirSync(join(empty, 'Two.app'))

    expect(() => findApplicationBundle(empty)).toThrow('found 2')
  })
})

describe('the replacement script', () => {
  it('waits for the running app to quit, swaps the bundle as a unit, and relaunches it', () => {
    const script = replacementScript({
      pid: 4242,
      stagedBundle: '/tmp/staged/Duty Tracker.app',
      targetBundle: '/Users/someone/Applications/Duty Tracker.app'
    })

    expect(script).toContain('while kill -0 4242 2>/dev/null; do sleep 0.2; done')
    expect(script).toContain(`mv '/Users/someone/Applications/Duty Tracker.app'`)
    expect(script).toContain(`mv '/tmp/staged/Duty Tracker.app' '/Users/someone/Applications/Duty Tracker.app'`)
    // The old bundle is restored if the new one cannot be moved into place, and a partial move is
    // removed first so restoring the backup cannot fail on top of it.
    expect(script).toContain(`mv '/Users/someone/Applications/Duty Tracker.app.updating'`)
    expect(script).toContain(`rm -rf '/Users/someone/Applications/Duty Tracker.app'`)
    expect(script).toContain(`open '/Users/someone/Applications/Duty Tracker.app'`)
  })

  it('cleans up the archive and itself once the swap has succeeded', () => {
    const script = replacementScript({
      pid: 4242,
      stagedBundle: '/tmp/staging/unpacked/Duty Tracker.app',
      targetBundle: '/Users/someone/Applications/Duty Tracker.app',
      scriptPath: '/tmp/duty-tracker-update-4242.sh'
    })

    expect(script).toContain(`rm -f '/tmp/staging/update.zip'`)
    expect(script).toContain(`rm -f '/tmp/duty-tracker-update-4242.sh'`)
  })

  it('removes the pending directory on success and on either failure, so none of them is retried', () => {
    const script = replacementScript({
      pid: 4242,
      stagedBundle: '/cache/updater/pending/unpacked/Duty Tracker.app',
      targetBundle: '/Users/someone/Applications/Duty Tracker.app',
      pendingDirectory: '/cache/updater/pending',
      scriptPath: '/tmp/duty-tracker-update-4242.sh'
    })

    // Once per failure branch, once on the success path: a spent or broken pending update is
    // gone whichever way the swap went, and the next launch cannot restore it.
    expect(script.match(/rm -rf '\/cache\/updater\/pending'/g)).toHaveLength(3)
    expect(script).not.toContain(`rm -f '/cache/updater/pending/update.zip'`)
  })

  it('quotes a path with an apostrophe so the shell does not end the string early', () => {
    expect(shellQuote("/Users/o'brien/Applications/Duty Tracker.app")).toBe(
      `'/Users/o'\\''brien/Applications/Duty Tracker.app'`
    )
  })
})

describe('a script written to disk', () => {
  it('is written executable, so /bin/sh runs the swap after the app has gone', () => {
    const directory = temporaryDirectory()
    const path = join(directory, 'update.sh')

    writeReplacementScript(path, { pid: 1, stagedBundle: '/a', targetBundle: '/b' })

    expect(readFileSync(path, 'utf8')).toBe(
      replacementScript({ pid: 1, stagedBundle: '/a', targetBundle: '/b', scriptPath: path })
    )
    expect(statSync(path).mode & 0o777).toBe(0o755 & ~process.umask())
  })
})

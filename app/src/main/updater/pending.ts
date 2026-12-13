import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { findApplicationBundle, unpackArchive, type CommandRunner } from './install'
import {
  checkArchive,
  compareVersions,
  parseManifest,
  verifyManifestSignature,
  type UpdateManifest
} from './manifest'

/**
 * A staged update that outlives the launch that downloaded it (#507's second half).
 *
 * The staging directory the platform layer picks — the per-user Caches directory, where a
 * downloaded-but-not-yet-installed update belongs: the system may purge it, and a purge is
 * recovered by downloading again, never by installing something half-there. This module is the
 * record of what was staged: `pending.json` holds the full signed manifest the archive was
 * verified against, written only after the archive unpacked. Its presence is the marker that
 * staging finished; a directory without it is a download interrupted mid-way.
 *
 * Restoring trusts nothing in the directory: the manifest is parsed and its signature checked
 * again, the version must still be ahead of the running build, and the kept archive must still
 * match the manifest's size and checksum. Anything short of that discards the whole directory —
 * a cache the system (or a cleaner) emptied partially must not resurrect a bundle nobody verified.
 */

export interface PendingUpdate {
  readonly version: string
  readonly bundle: string
}

export interface PendingReadOptions {
  currentVersion: string
  publicKey: string
}

/** Records a staged archive's manifest; called only once the archive has unpacked. */
export function writePendingUpdate(directory: string, manifest: UpdateManifest): void {
  writeFileSync(join(directory, 'pending.json'), JSON.stringify(manifest))
}

/**
 * Removes the whole staged update: archive, unpacked bundle and marker, whatever survived.
 * Never throws: an unusable cache (a directory the system made read-only between launches) must
 * not block startup — the next stage or restore simply tries the removal again.
 */
export function discardPendingUpdate(directory: string): void {
  try {
    rmSync(directory, { recursive: true, force: true })
  } catch {
    // Left for the next attempt; nothing restorable is claimed from a directory we could not clear.
  }
}

/**
 * The staged update in `directory`, re-validated against the running build, or `null` when there
 * is nothing trustworthy to install. A missing marker means nothing was ever staged and the
 * directory is left for the next stage to clear; a marker whose update no longer validates
 * discards the directory as it answers `null`.
 */
export function readPendingUpdate(directory: string, options: PendingReadOptions): PendingUpdate | null {
  if (!existsSync(join(directory, 'pending.json'))) {
    return null
  }

  try {
    const manifest = validatedManifest(directory, options)

    return { version: manifest.version, bundle: findApplicationBundle(join(directory, 'unpacked')) }
  } catch {
    discardPendingUpdate(directory)

    return null
  }
}

/**
 * The restored bundle, rebuilt from the verified archive rather than trusted as unpacked.
 *
 * The archive checksum vouches for `update.zip`, not for the directory unpacked from it last
 * launch: a cache emptied half-way can leave an `.app` shell whose executable is gone, and
 * installing that shell would replace the working app with a broken one — successfully, since
 * the swap's moves still succeed. So restoration deletes the unpacked tree and unpacks the
 * re-validated archive again (`ditto`, via `unpackArchive`); only the result is installable.
 * Runs inside the checker's recheck, so no install path can race ahead of it.
 */
export async function refreshPendingBundle(
  directory: string,
  options: PendingReadOptions & { run?: CommandRunner }
): Promise<PendingUpdate | null> {
  try {
    const manifest = validatedManifest(directory, options)
    const unpacked = join(directory, 'unpacked')

    rmSync(unpacked, { recursive: true, force: true })
    await unpackArchive(join(directory, 'update.zip'), unpacked, options.run)

    return { version: manifest.version, bundle: findApplicationBundle(unpacked) }
  } catch {
    discardPendingUpdate(directory)

    return null
  }
}

/** The marker's manifest, if the signature, ordering and kept archive all still vouch for it. */
function validatedManifest(directory: string, options: PendingReadOptions): UpdateManifest {
  const manifest = parseManifest(
    JSON.parse(readFileSync(join(directory, 'pending.json'), 'utf8')) as unknown
  )

  if (!verifyManifestSignature(manifest, options.publicKey)) {
    throw new Error('the pending manifest is not signed by the trusted key')
  }

  if (compareVersions(manifest.version, options.currentVersion) <= 0) {
    throw new Error('the pending update is not ahead of the running build')
  }

  if (checkArchive(readFileSync(join(directory, 'update.zip')), manifest) !== 'ok') {
    throw new Error('the pending archive no longer matches its manifest')
  }

  return manifest
}

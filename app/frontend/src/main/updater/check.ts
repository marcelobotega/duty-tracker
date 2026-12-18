import {
  checkArchive,
  compareVersions,
  parseManifest,
  verifyManifestSignature,
  type UpdateManifest
} from './manifest'

/**
 * One update check, with every I/O behind a app so the acceptance cases — bad signature, checksum
 * mismatch, offline, downgrade — are ordinary inputs (#507).
 *
 * The order is the point. The manifest is parsed and its signature checked before a single byte of
 * the archive is requested; the archive's size and checksum are checked before it reaches the
 * unpacker. A step that fails returns an outcome and nothing is ever installed: only `ready` names a
 * staged bundle.
 */
export type UpdateOutcome =
  | { readonly kind: 'up-to-date'; readonly version: string }
  | { readonly kind: 'ready'; readonly version: string; readonly bundle: string }
  | { readonly kind: 'refused'; readonly version: string; readonly reason: 'downgrade' }
  | { readonly kind: 'offline'; readonly message: string }
  | { readonly kind: 'invalid'; readonly message: string }
  | { readonly kind: 'failed'; readonly message: string }

export interface UpdateSource {
  /** The manifest's JSON, unvalidated: parsing is this module's job. */
  fetchManifest(url: string): Promise<unknown>
  /**
   * The archive bytes. `expectedSize` is the signed manifest's size, so the transport can stop an
   * oversized body before reading it; the byte length is checked again here.
   */
  download(url: string, expectedSize: number): Promise<Uint8Array>
}

/** Unpacks a verified archive and answers the bundle it produced; the platform owns the temp dir. */
export type StageUpdate = (archive: Uint8Array, manifest: UpdateManifest) => Promise<string>

/**
 * A response that arrived but was not what the updater asked for: an oversized body, one that
 * announces another size, or none at all. It is a bad update, not a bad connection, so the check
 * discards it as invalid rather than telling the user they are offline.
 */
export class UpdateIntegrityError extends Error {}

export interface UpdateCheckOptions {
  currentVersion: string
  manifestUrl: string
  publicKey: string
  source: UpdateSource
  stage: StageUpdate
  /**
   * Consulted once the manifest has vouched for a newer build, before the archive downloads.
   * The caller answers false when automatic updates were turned off while this check was in
   * flight, so a check that started enabled does not download against the user's new setting.
   */
  shouldDownload?: () => boolean
}

export async function checkForUpdate(options: UpdateCheckOptions): Promise<UpdateOutcome> {
  let rawManifest: unknown

  try {
    rawManifest = await options.source.fetchManifest(options.manifestUrl)
  } catch (error) {
    return failure(error)
  }

  let manifest: UpdateManifest

  try {
    manifest = parseManifest(rawManifest)
  } catch {
    return { kind: 'invalid', message: 'The update manifest is not readable.' }
  }

  if (!verifyManifestSignature(manifest, options.publicKey)) {
    return {
      kind: 'invalid',
      message: `Update ${manifest.version} is not signed by the key this app trusts.`
    }
  }

  const ordering = compareVersions(manifest.version, options.currentVersion)

  // A release running older than the installed one is a mistake, not an update. Installing it
  // would silently downgrade someone who is already ahead.
  if (ordering < 0) {
    return { kind: 'refused', version: manifest.version, reason: 'downgrade' }
  }

  if (ordering === 0) {
    return { kind: 'up-to-date', version: options.currentVersion }
  }

  if (options.shouldDownload?.() === false) {
    return { kind: 'failed', message: 'Automatic updates are off.' }
  }

  let archive: Uint8Array

  try {
    archive = await options.source.download(manifest.url, manifest.size)
  } catch (error) {
    return failure(error)
  }

  const archiveCheck = checkArchive(archive, manifest)

  if (archiveCheck === 'size-mismatch') {
    return {
      kind: 'invalid',
      message: `Update ${manifest.version} is not the size its manifest declares.`
    }
  }

  if (archiveCheck === 'checksum-mismatch') {
    return {
      kind: 'invalid',
      message: `Update ${manifest.version} does not match its manifest's checksum.`
    }
  }

  try {
    return { kind: 'ready', version: manifest.version, bundle: await options.stage(archive, manifest) }
  } catch (error) {
    return { kind: 'failed', message: describe(error) }
  }
}

export type PendingRecheck = 'keep' | 'discard'

export interface PendingRecheckOptions {
  currentVersion: string
  manifestUrl: string
  publicKey: string
  source: UpdateSource
  /** The version staged by an earlier launch. */
  pendingVersion: string
}

/**
 * Whether a pending update survives a fresh look at the published manifest. Only the manifest is
 * fetched: the archive is already on disk and locally re-validated by `updater/pending.ts`.
 *
 * A manifest that cannot be read or verified answers `keep`, not `discard`: the pending update
 * was signed and checksummed when it downloaded, and a broken or unreachable feed must not throw
 * it away — the next launch rechecks. A signed manifest discards a pending build it has moved
 * past in either direction: a newer release supersedes it (the caller downloads that instead),
 * a yanked one must not install, and one the running build already matches is simply done.
 */
export async function recheckPendingUpdate(
  options: PendingRecheckOptions
): Promise<PendingRecheck> {
  let manifest: UpdateManifest

  try {
    manifest = parseManifest(await options.source.fetchManifest(options.manifestUrl))
  } catch {
    return 'keep'
  }

  if (!verifyManifestSignature(manifest, options.publicKey)) {
    return 'keep'
  }

  if (compareVersions(manifest.version, options.currentVersion) <= 0) {
    return 'discard'
  }

  return manifest.version === options.pendingVersion ? 'keep' : 'discard'
}

function failure(error: unknown): UpdateOutcome {
  return error instanceof UpdateIntegrityError
    ? { kind: 'invalid', message: describe(error) }
    : { kind: 'offline', message: describe(error) }
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

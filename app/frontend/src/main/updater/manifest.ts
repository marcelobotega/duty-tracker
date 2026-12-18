import { createHash, createPublicKey, verify } from 'node:crypto'
import { z } from 'zod'

/**
 * `latest.json`, the one document the updater trusts (#507). The release script
 * (`scripts/sign-manifest.mjs`) writes it; nothing else may.
 *
 * `signature` is ed25519 over `signingPayload`: the four other fields as a JSON array, in the order
 * below and with no whitespace. The array rather than the object is deliberate — canonical JSON is
 * a parser question, and a field list is not — and the release script builds the same string.
 */
export const updateManifestSchema = z.object({
  /** `MAJOR.MINOR.PATCH`; the running app compares it with `app.getVersion()`. */
  version: z.string().regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/, 'not a release version'),
  /** HTTPS only: the archive travels over the same origin the manifest vouches for. */
  url: z
    .url()
    .refine((value) => value.startsWith('https://'), 'the archive URL must be HTTPS'),
  /** Bytes. The download is capped at this before the body is read, then checked again after. */
  size: z.int().positive(),
  /** Lower-case hex SHA-256 of the archive. */
  sha256: z.string().regex(/^[0-9a-f]{64}$/, 'not a SHA-256 digest'),
  /** Base64 ed25519 signature over `signingPayload(manifest)`. */
  signature: z.string().regex(/^[A-Za-z0-9+/]+={0,2}$/, 'not a base64 signature')
})

export type UpdateManifest = z.infer<typeof updateManifestSchema>

/** The bytes the signature covers. Both this file and `scripts/sign-manifest.mjs` build them. */
export function signingPayload(manifest: UpdateManifest): Buffer {
  return Buffer.from(
    JSON.stringify([manifest.version, manifest.url, manifest.size, manifest.sha256]),
    'utf8'
  )
}

export function parseManifest(raw: unknown): UpdateManifest {
  return updateManifestSchema.parse(raw)
}

/** `true` only for a signature this public key produced over these four fields. */
export function verifyManifestSignature(
  manifest: UpdateManifest,
  publicKeyBase64: string
): boolean {
  try {
    const key = createPublicKey({
      key: Buffer.from(publicKeyBase64, 'base64'),
      format: 'der',
      type: 'spki'
    })

    return verify(
      null,
      signingPayload(manifest),
      key,
      Buffer.from(manifest.signature, 'base64')
    )
  } catch {
    // A malformed key or signature is a refusal, not a crash: the caller discards the manifest.
    return false
  }
}

export type ArchiveCheck = 'ok' | 'size-mismatch' | 'checksum-mismatch'

/** Size first: it is the cheap check, and a truncated download should not be hashed. */
export function checkArchive(bytes: Uint8Array, manifest: UpdateManifest): ArchiveCheck {
  if (bytes.byteLength !== manifest.size) {
    return 'size-mismatch'
  }

  const digest = createHash('sha256').update(bytes).digest('hex')

  return digest === manifest.sha256 ? 'ok' : 'checksum-mismatch'
}

/**
 * Numeric comparison of the three release segments. `1.10.0` is newer than `1.9.0`, which string
 * comparison gets wrong. A segment is a run of digits without leading zeros by the schema, so
 * comparing length and then lexicographically is numeric order at any size; nothing is converted to
 * `Number`, so two distinct large versions cannot collapse into the same unsafe integer.
 */
export function compareVersions(left: string, right: string): number {
  const leftParts = left.split('.')
  const rightParts = right.split('.')

  for (let index = 0; index < 3; index += 1) {
    const difference = compareSegments(leftParts[index] ?? '0', rightParts[index] ?? '0')

    if (difference !== 0) {
      return difference
    }
  }

  return 0
}

function compareSegments(left: string, right: string): number {
  if (left.length !== right.length) {
    return left.length - right.length
  }

  if (left === right) {
    return 0
  }

  return left < right ? -1 : 1
}

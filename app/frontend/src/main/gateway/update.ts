import { UpdateIntegrityError, type UpdateSource } from '../updater/check'

/**
 * The network half of the updater (#507): the manifest and the archive come from GitHub Releases.
 *
 * A redirect is followed here, unlike the calendar-feed gateway: `releases/latest/download/...` is a
 * redirect by design, and release assets are served from a signed objects host. The URL rule that
 * matters — HTTPS — is checked before the request leaves the machine.
 */
export const MANIFEST_URL =
  'https://github.com/marcelorodrigo/duty-tracker/releases/latest/download/latest.json'

export const MANIFEST_TIMEOUT_MS = 15_000
export const DOWNLOAD_TIMEOUT_MS = 5 * 60_000

/** A manifest is a handful of fields; this cap keeps a redirect or a wrong asset from being read. */
export const MAX_MANIFEST_BYTES = 64 * 1024

/** Half a gigabyte is already far beyond an Electron bundle; the cap is a guard, not a budget. */
export const MAX_ARCHIVE_BYTES = 512 * 1024 * 1024

export type FetchImplementation = (
  url: string,
  init: { readonly signal: AbortSignal; readonly redirect: 'follow' }
) => Promise<Response>

export function createGitHubUpdateSource(
  fetchImplementation: FetchImplementation = (url, init) => fetch(url, init),
  limits: { readonly maxArchiveBytes?: number } = {}
): UpdateSource {
  const maxArchiveBytes = limits.maxArchiveBytes ?? MAX_ARCHIVE_BYTES

  return {
    async fetchManifest(url: string): Promise<unknown> {
      requireHttps(url)

      const response = await fetchImplementation(url, {
        signal: AbortSignal.timeout(MANIFEST_TIMEOUT_MS),
        redirect: 'follow'
      })

      if (!response.ok) {
        throw new Error(`the update manifest answered ${String(response.status)}`)
      }

      const body = await readBoundedBody(response, {
        limit: MAX_MANIFEST_BYTES,
        subject: 'the update manifest'
      })

      return JSON.parse(new TextDecoder().decode(body)) as unknown
    },

    async download(url: string, expectedSize: number): Promise<Uint8Array> {
      requireHttps(url)

      const response = await fetchImplementation(url, {
        signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
        redirect: 'follow'
      })

      if (!response.ok) {
        throw new Error(`the update archive answered ${String(response.status)}`)
      }

      return readBoundedBody(response, {
        limit: maxArchiveBytes,
        expectedSize,
        subject: 'the update archive'
      })
    }
  }
}

/**
 * Reads a response body with a byte budget, refusing an oversized body before it is parsed or kept.
 * `expectedSize` is the signed manifest's size: a body that announces another one is the wrong
 * archive (or an attack) and is refused before it is read.
 */
async function readBoundedBody(
  response: Response,
  limits: { readonly limit: number; readonly expectedSize?: number; readonly subject: string }
): Promise<Uint8Array> {
  const { limit, expectedSize, subject } = limits
  const declaredHeader = response.headers.get('content-length')
  const declared = declaredHeader === null ? Number.NaN : Number(declaredHeader)

  if (Number.isFinite(declared) && declared > limit) {
    throw new UpdateIntegrityError(`${subject} is larger than this updater will accept`)
  }

  if (expectedSize !== undefined && Number.isFinite(declared) && declared !== expectedSize) {
    throw new UpdateIntegrityError(
      `${subject} announced ${String(declared)} bytes, expected ${String(expectedSize)}`
    )
  }

  if (response.body === null) {
    throw new UpdateIntegrityError(`${subject} had no body`)
  }

  const chunks: Uint8Array[] = []
  let total = 0

  // Sequential by necessity: chunks must arrive in order and be counted as they stream.
  for await (const chunk of response.body) {
    total += chunk.byteLength

    // Checked as it arrives too: a chunked response declares no length, so the budget rather than a
    // number read after the whole body is in hand is what stops it. Throwing out of the loop closes
    // the iterator, which cancels the stream — the release the explicit `reader.cancel()` gave.
    if (total > limit) {
      throw new UpdateIntegrityError(`${subject} is larger than this updater will accept`)
    }

    if (expectedSize !== undefined && total > expectedSize) {
      throw new UpdateIntegrityError(
        `${subject} is longer than the ${String(expectedSize)} bytes its manifest declares`
      )
    }

    chunks.push(chunk)
  }

  const body = new Uint8Array(total)
  let offset = 0

  for (const chunk of chunks) {
    body.set(chunk, offset)
    offset += chunk.byteLength
  }

  return body
}

function requireHttps(url: string): void {
  if (!url.startsWith('https://')) {
    throw new Error('the updater only speaks HTTPS')
  }
}

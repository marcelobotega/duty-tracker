import { describe, expect, it, vi } from 'vitest'
import {
  MANIFEST_URL,
  MAX_MANIFEST_BYTES,
  createGitHubUpdateSource,
  type FetchImplementation
} from '../../../src/main/gateway/update'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' }
  })
}

describe('the GitHub update source', () => {
  it('reads the manifest from the releases URL the app ships with', async () => {
    expect(MANIFEST_URL).toBe(
      'https://github.com/marcelorodrigo/duty-tracker/releases/latest/download/latest.json'
    )
  })

  it('returns the manifest unparsed, so the updater’s schema is the one that judges it', async () => {
    const fetchImplementation = vi.fn<FetchImplementation>(async () => jsonResponse({ any: 'thing' }))
    const source = createGitHubUpdateSource(fetchImplementation)

    await expect(source.fetchManifest(MANIFEST_URL)).resolves.toEqual({ any: 'thing' })
  })

  it('refuses a plain-HTTP manifest before any request leaves the machine', async () => {
    const fetchImplementation = vi.fn<FetchImplementation>()
    const source = createGitHubUpdateSource(fetchImplementation)

    await expect(source.fetchManifest('http://example.com/latest.json')).rejects.toThrow('HTTPS')
    expect(fetchImplementation).not.toHaveBeenCalled()
  })

  it('refuses a manifest whose declared length is past the manifest cap', async () => {
    const source = createGitHubUpdateSource(
      async () =>
        new Response('{}', {
          headers: { 'content-length': String(MAX_MANIFEST_BYTES + 1) }
        })
    )

    await expect(source.fetchManifest(MANIFEST_URL)).rejects.toThrow('larger')
  })

  it('stops a chunked manifest that grows past the manifest cap', async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(MAX_MANIFEST_BYTES))
        controller.enqueue(new Uint8Array([1]))
        controller.close()
      }
    })
    const source = createGitHubUpdateSource(async () => new Response(stream))

    await expect(source.fetchManifest(MANIFEST_URL)).rejects.toThrow('larger')
  })

  it('reports a non-success status as a failed check', async () => {
    const source = createGitHubUpdateSource(async () => new Response('missing', { status: 404 }))

    await expect(source.fetchManifest(MANIFEST_URL)).rejects.toThrow('404')
  })

  it('downloads the archive as bytes', async () => {
    const source = createGitHubUpdateSource(async () => new Response(new Uint8Array([7, 8, 9])))

    await expect(source.download('https://example.test/app.zip', 3)).resolves.toEqual(
      new Uint8Array([7, 8, 9])
    )
  })

  it('refuses an archive whose declared length is past the cap', async () => {
    const source = createGitHubUpdateSource(
      async () => new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-length': '3' } }),
      { maxArchiveBytes: 2 }
    )

    await expect(source.download('https://example.test/app.zip', 3)).rejects.toThrow('larger')
  })

  it('stops a chunked body that grows past the cap, which declares no length', async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array([1, 2]))
        controller.enqueue(new Uint8Array([3, 4]))
        controller.close()
      }
    })
    const source = createGitHubUpdateSource(async () => new Response(stream), {
      maxArchiveBytes: 3
    })

    await expect(source.download('https://example.test/app.zip', 4)).rejects.toThrow('larger')
  })

  it('cancels a chunked body that grows past the cap, releasing the stream', async () => {
    const cancel = vi.fn()
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array([1, 2]))
        controller.enqueue(new Uint8Array([3, 4]))
        // Never closed: only cancellation ends it.
      },
      cancel
    })
    const source = createGitHubUpdateSource(async () => new Response(stream), {
      maxArchiveBytes: 3
    })

    await expect(source.download('https://example.test/app.zip', 4)).rejects.toThrow('larger')
    expect(cancel).toHaveBeenCalledOnce()
  })

  it('refuses an archive URL that is not HTTPS', async () => {
    const source = createGitHubUpdateSource(async () => new Response(new Uint8Array([1])))

    await expect(source.download('http://example.test/app.zip', 1)).rejects.toThrow('HTTPS')
  })

  it('refuses a body that announces a size other than the signed one before reading it', async () => {
    const source = createGitHubUpdateSource(
      async () => new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-length': '5' } })
    )

    await expect(source.download('https://example.test/app.zip', 3)).rejects.toThrow(
      'announced 5 bytes, expected 3'
    )
  })

  it('stops a chunked body that runs past the signed size', async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array([1, 2]))
        controller.enqueue(new Uint8Array([3, 4]))
        controller.close()
      }
    })
    const source = createGitHubUpdateSource(async () => new Response(stream))

    await expect(source.download('https://example.test/app.zip', 3)).rejects.toThrow(
      'longer than the 3 bytes'
    )
  })
})

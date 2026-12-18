import { beforeEach, describe, expect, it, vi } from 'vitest'

type ProtocolHandler = (request: { url: string }) => Promise<Response>

const { handlers, netFetch } = vi.hoisted(() => {
  const handlers = new Map<string, ProtocolHandler>()
  const netFetch = vi.fn(async () => new Response('dev asset'))

  return { handlers, netFetch }
})

vi.mock('electron', () => ({
  net: { fetch: netFetch },
  protocol: {
    registerSchemesAsPrivileged: vi.fn(),
    handle: vi.fn((scheme: string, handler: ProtocolHandler) => {
      handlers.set(scheme, handler)
    })
  }
}))

vi.stubEnv('ELECTRON_RENDERER_URL', 'http://localhost:5173/')

const { registerAppProtocol } = await import('../../../src/main/platform/protocol')

registerAppProtocol()

const handler = handlers.get('app')!

beforeEach(() => {
  netFetch.mockClear()
})

describe('registerAppProtocol in development', () => {
  it('fetches the request path and query from the dev server only', async () => {
    const response = await handler({ url: 'app://bundle/assets/main.js?v=1' })

    expect(netFetch).toHaveBeenCalledWith('http://localhost:5173/assets/main.js?v=1')
    expect(response.status).toBe(200)
    expect(response.headers.get('content-security-policy')).toContain("default-src 'self'")
  })

  it('keeps a protocol-relative path on the dev server', async () => {
    await handler({ url: 'app://bundle//evil.example/x' })

    expect(netFetch).toHaveBeenCalledWith('http://localhost:5173//evil.example/x')
  })

  it('refuses a request that is not for the bundle origin without fetching', async () => {
    const response = await handler({ url: 'app://bundle.evil.example/secret' })

    expect(response.status).toBe(404)
    expect(netFetch).not.toHaveBeenCalled()
  })
})

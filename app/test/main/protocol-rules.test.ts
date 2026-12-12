import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  APP_ORIGIN,
  appPathFor,
  appRequestTarget,
  contentSecurityPolicy,
  devServerRequestUrl
} from '../../src/main/platform/protocol-rules'

const rendererRoot = join('/opt', 'duty-tracker', 'out', 'renderer')

describe('appPathFor', () => {
  it('serves index.html for the root and maps asset paths inside the bundle', () => {
    expect(appPathFor(rendererRoot, '/')).toBe(join(rendererRoot, 'index.html'))
    expect(appPathFor(rendererRoot, '/assets/main.js')).toBe(
      join(rendererRoot, 'assets', 'main.js')
    )
  })

  it('refuses a path that leaves the renderer bundle, encoded or not', () => {
    expect(appPathFor(rendererRoot, '/../../etc/passwd')).toBeNull()
    expect(appPathFor(rendererRoot, '/%2e%2e/%2e%2e/etc/passwd')).toBeNull()
    expect(appPathFor(rendererRoot, '/assets/../../../etc/passwd')).toBeNull()
    expect(appPathFor(rendererRoot, '/%zz')).toBeNull()
  })
})

describe('appRequestTarget', () => {
  it("hands on only the path and query of this bundle's own origin", () => {
    expect(appRequestTarget(`${APP_ORIGIN}/assets/main.js?v=1`)).toEqual({
      pathname: '/assets/main.js',
      search: '?v=1'
    })
  })

  it('refuses another origin, a look-alike host, and an unparseable URL', () => {
    expect(appRequestTarget('https://evil.example/assets/main.js')).toBeNull()
    expect(appRequestTarget('app://bundle.evil.example/secret')).toBeNull()
    expect(appRequestTarget('file:///etc/passwd')).toBeNull()
    expect(appRequestTarget('not a url')).toBeNull()
  })
})

describe('devServerRequestUrl', () => {
  it('stays on the dev server when the path starts with //', () => {
    // `new URL('//evil.example/x', base)` would resolve protocol-relatively, to another origin.
    expect(devServerRequestUrl('http://localhost:5173/', '//evil.example/x', '').href).toBe(
      'http://localhost:5173//evil.example/x'
    )
  })

  it('keeps the path and the query string of the request', () => {
    expect(devServerRequestUrl('http://localhost:5173/', '/@vite/client', '').href).toBe(
      'http://localhost:5173/@vite/client'
    )
    expect(devServerRequestUrl('http://localhost:5173/', '/src/main.ts', '?v=1').href).toBe(
      'http://localhost:5173/src/main.ts?v=1'
    )
  })

  it('never returns a URL on another origin than the dev server', () => {
    for (const pathname of ['//evil.example/x', '/\\evil.example/x', '/%2f%2fevil.example/x']) {
      const url = devServerRequestUrl('http://localhost:5173/', pathname, '')

      expect(url.origin).toBe('http://localhost:5173')
    }
  })
})

describe('contentSecurityPolicy', () => {
  it('locks the production renderer to its own origin and adds no dev server', () => {
    const policy = contentSecurityPolicy()

    expect(policy).toContain("default-src 'self'")
    expect(policy).toContain("connect-src 'self'")
    expect(policy).toContain("object-src 'none'")
    expect(policy).toContain("frame-ancestors 'none'")
    expect(policy).not.toContain('ws:')
  })

  it('allows the Vite HMR socket and nothing more when a dev server is configured', () => {
    const policy = contentSecurityPolicy('http://localhost:5173/')

    expect(policy).toContain("connect-src 'self' ws://localhost:5173")
    expect(policy).toContain("script-src 'self'")
    expect(policy).not.toContain("'unsafe-eval'")
  })
})

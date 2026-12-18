import { resolve, sep } from 'node:path'

export const APP_SCHEME = 'app'
export const APP_HOST = 'bundle'
export const APP_ORIGIN = `${APP_SCHEME}://${APP_HOST}`
export const APP_ENTRY_URL = `${APP_ORIGIN}/index.html`

/**
 * Maps an `app://` request path to a file inside the renderer bundle, or `null` when the request
 * tries to leave it. `resolve` collapses `..`, so the containment check is what stops a request
 * like `/../../etc/passwd` or its percent-encoded form from reading the filesystem.
 */
/**
 * The target of an `app://` request, or `null` when the request is not for this bundle's own
 * origin. Only the path and query are handed on — the protocol handler always builds the URL it
 * fetches (the dev server's, or a file inside the bundle) from a fixed base, so a request can
 * never steer it to another origin.
 */
export function appRequestTarget(requestUrl: string): { pathname: string; search: string } | null {
  let url: URL

  try {
    url = new URL(requestUrl)
  } catch {
    return null
  }

  // `url.origin` is the string 'null' for a non-special scheme like `app:`, so the scheme and
  // host are compared directly.
  if (url.protocol !== `${APP_SCHEME}:` || url.host !== APP_HOST) {
    return null
  }

  return { pathname: url.pathname, search: url.search }
}

export function appPathFor(rendererRoot: string, pathname: string): string | null {
  const decoded = decodePathname(pathname)
  if (decoded === null) {
    return null
  }

  const relative = decoded.endsWith('/') ? `${decoded}index.html` : decoded
  const resolved = resolve(rendererRoot, `.${relative}`)

  if (resolved !== rendererRoot && !resolved.startsWith(`${rendererRoot}${sep}`)) {
    return null
  }

  return resolved
}

export function contentSecurityPolicy(devServerUrl?: string): string {
  const connectSources = ["'self'"]

  if (devServerUrl) {
    connectSources.push(webSocketOrigin(devServerUrl))
  }

  return [
    "default-src 'self'",
    "script-src 'self'",
    // Vue's `:style` bindings and `v-show` reach the DOM as style attributes; blocking inline
    // styles breaks them.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self' data:",
    `connect-src ${connectSources.join(' ')}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'"
  ].join('; ')
}

/**
 * The dev server URL for an `app://` request. The path is assigned, not resolved as a URL reference:
 * `new URL('//evil.example/x', devServerUrl)` would treat a path that starts with `//` as
 * protocol-relative and send the request to another origin. The protocol handler still verifies
 * the built URL's scheme and host against the dev server's before fetching it.
 */
export function devServerRequestUrl(
  devServerUrl: string,
  pathname: string,
  search: string
): URL {
  const url = new URL(devServerUrl)
  url.pathname = pathname
  url.search = search
  url.hash = ''

  return url
}

function decodePathname(pathname: string): string | null {
  try {
    return decodeURIComponent(pathname)
  } catch {
    return null
  }
}

function webSocketOrigin(devServerUrl: string): string {
  const url = new URL(devServerUrl)
  const protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'

  return `${protocol}//${url.host}`
}

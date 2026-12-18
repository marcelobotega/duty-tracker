const EXTERNAL_PROTOCOLS = new Set(['https:', 'http:', 'mailto:'])

/** True when `url` stays inside the application's own origin, i.e. the window may navigate there. */
export function isInternalUrl(url: string, origin: string): boolean {
  try {
    const requested = new URL(url)
    const allowed = new URL(origin)

    // Compared by hand: `app://` is a non-special scheme outside a browser, so `URL.origin` is the
    // opaque `"null"` and never equals anything.
    return requested.protocol === allowed.protocol && requested.host === allowed.host
  } catch {
    return false
  }
}

/**
 * The URL to hand to `shell.openExternal`, or `null` when it is not something a browser may open.
 * Everything else (`javascript:`, `file:`, `app:`) is dropped rather than opened.
 */
export function externalUrlFor(url: string): string | null {
  let parsed: URL

  try {
    parsed = new URL(url)
  } catch {
    return null
  }

  return EXTERNAL_PROTOCOLS.has(parsed.protocol) ? parsed.href : null
}

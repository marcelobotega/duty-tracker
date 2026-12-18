import { describe, expect, it } from 'vitest'
import { APP_CSS, rule, stripComments } from './support/app-css'

/**
 * The shell's native title-bar band (#766): WKWebView has no drag opt-out, so the only drag region
 * is the empty band and the sidebar toggle sits below it.
 */
describe('the window chrome band (#766)', () => {
  it('keeps the sidebar toggle below the band without an app-region override', () => {
    const toggle = rule('.app-sidebar-toggle')

    expect(toggle).toContain('top: calc(var(--titlebar-height) + 8px)')
    expect(toggle).not.toContain('app-region')
    expect(stripComments(APP_CSS)).not.toContain('app-region: no-drag')
    expect(rule('.app-shell__band-drag')).toContain('app-region: drag')
  })
})

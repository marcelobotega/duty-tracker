import { userEvent } from 'vitest/browser'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  installDefaultBridge,
  mountApp,
  type MountedRenderer
} from './support/renderer'

/**
 * The title-bar sidebar toggle in a real browser: a real press on the control flips the docked
 * state, and the hidden panel's `inert` attribute really takes it out of the page. Happy-dom
 * records attributes too, but the `@vitest/browser-playwright` click path and the browser's own
 * handling of `inert` are only real here.
 */
let mounted: MountedRenderer | undefined

beforeEach(() => {
  installDefaultBridge()
})

afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

describe('the sidebar toggle in real Chromium', () => {
  it('hides and shows the panel, with inert set only while it is hidden', async () => {
    mounted = await mountApp('/')

    const panel = document.querySelector<HTMLElement>('#app-sidebar')
    expect(panel).not.toBeNull()
    expect(panel?.hasAttribute('inert')).toBe(false)

    await userEvent.click(document.querySelector<HTMLElement>('[data-test="sidebar-collapse"]')!)

    await vi.waitFor(() => {
      expect(document.querySelector('[data-test="sidebar-expand"]')).not.toBeNull()
    })
    expect(panel?.hasAttribute('inert')).toBe(true)

    await userEvent.click(document.querySelector<HTMLElement>('[data-test="sidebar-expand"]')!)

    await vi.waitFor(() => {
      expect(document.querySelector('[data-test="sidebar-collapse"]')).not.toBeNull()
    })
    expect(panel?.hasAttribute('inert')).toBe(false)
  })
})

import { userEvent } from 'vitest/browser'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EARNINGS } from '../renderer/support/data'
import { success } from '../renderer/support/mock-bridge'
import {
  installDefaultBridge,
  linkNamed,
  mountApp,
  type MountedRenderer
} from './support/renderer'

/**
 * The real router in a real browser: hash history drives `window.location.hash`, the browser
 * follows the rendered links, a Settings redirect and Back land on the screens the route map
 * names, and a deep link rebuilds the same screen from the address alone. The happy-dom suites
 * prove the route table with memory history; this proves the history the window actually uses.
 */
let mounted: MountedRenderer | undefined

function heading(): string | undefined {
  return document.querySelector('h1')?.textContent?.trim()
}

afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

describe('hash-history navigation in real Chromium', () => {
  it('navigates through destinations and Settings panes, and Back returns to Periods', async () => {
    installDefaultBridge()
    mounted = await mountApp('/')

    expect(window.location.hash).toBe('#/')
    expect(heading()).toBe('5 Jan 2026 – 12 Jan 2026')

    await userEvent.click(linkNamed('.app-source-list', 'Periods')!)
    await vi.waitFor(() => {
      expect(window.location.hash).toBe('#/periods')
    })
    expect(heading()).toBe('Periods')

    await userEvent.click(document.querySelector<HTMLElement>('[data-test="settings-menu-trigger"]')!)
    await vi.waitFor(() => {
      const profile = [...document.body.querySelectorAll<HTMLElement>('[data-slot="menu-item"]')].find(
        (item) => item.textContent?.trim() === 'Profile'
      )

      expect(profile).toBeDefined()
      profile?.click()
    })
    await vi.waitFor(() => {
      expect(window.location.hash).toBe('#/settings/profile')
    })
    expect(heading()).toBe('Profile')
    expect(document.querySelector('.app-source-list')).toBeNull()

    const nav = document.querySelector<HTMLElement>('nav[aria-label="Settings"]')
    expect(nav?.querySelector('[aria-current="page"]')?.textContent?.trim()).toBe('Profile')

    await userEvent.click(linkNamed('nav[aria-label="Settings"]', 'Allowance')!)
    await vi.waitFor(() => {
      expect(window.location.hash).toBe('#/settings/allowance')
    })
    expect(heading()).toBe('Allowance')
    expect(nav?.querySelector('[aria-current="page"]')?.textContent?.trim()).toBe('Allowance')

    await userEvent.click(
      document.querySelector<HTMLElement>('[data-test="settings-back"]')!
    )
    await vi.waitFor(() => {
      expect(window.location.hash).toBe('#/periods')
    })
    expect(heading()).toBe('Periods')
    expect(document.querySelector('.app-source-list')).not.toBeNull()
  })

  it('lands on the segment a deep link names', async () => {
    installDefaultBridge({
      'onCallPeriods:getEarnings': () => success(EARNINGS)
    })

    mounted = await mountApp('/oncall/1/earnings')

    expect(window.location.hash).toBe('#/oncall/1/earnings')
    expect(heading()).toBe('5 Jan 2026 – 12 Jan 2026')
    expect(document.querySelector('[data-test="period-earnings"]')).not.toBeNull()
    expect(
      document.querySelector('[role="radio"][aria-checked="true"]')?.textContent?.trim()
    ).toBe('Earnings')
  })
})

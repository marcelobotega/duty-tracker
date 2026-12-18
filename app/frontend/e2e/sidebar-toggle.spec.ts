import type { Page } from '@playwright/test'
import { expect, test } from './support/fixtures'

/**
 * The window's frame (#675, #676), in the packaged bundle: the title-bar toggle hides and shows the
 * sidebar, and Settings is the one destination whose navigation lives in that column.
 *
 * The renderer suites prove the markup; only a real window proves the parts happy-dom cannot — the
 * `inert` attribute really removing the panel from the tab order, a hash-history reload landing on
 * the pane it names, Back walking the history it actually has, and the 1080 px step turning both
 * sidebars into the 64 px rail.
 */
async function startFromFirstRun(page: Page): Promise<void> {
  await page.getByTestId('choose-fresh').click()
  await page.getByTestId('hourly-rate').fill('100.00')
  await page.getByTestId('save-fresh').click()
  await expect(page.getByRole('button', { name: 'New period' })).toBeVisible()
}

test('the title-bar toggle hides and shows the sidebar in the packaged window', async ({ page }) => {
  await startFromFirstRun(page)

  const toggle = page.getByTestId('sidebar-collapse')
  await expect(toggle).toBeVisible()

  const box = await toggle.boundingBox()
  if (box === null) {
    throw new Error('sidebar toggle has no bounding box')
  }
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)

  await expect(page.getByTestId('sidebar-expand')).toBeVisible()
  await expect(page.locator('#app-sidebar')).toBeAttached()
  const inert = await page
    .locator('#app-sidebar')
    .evaluate((element) => element.hasAttribute('inert'))
  expect(inert).toBe(true)

  const shownBox = await page.getByTestId('sidebar-expand').boundingBox()
  if (shownBox === null) {
    throw new Error('show-sidebar toggle has no bounding box')
  }
  await page.mouse.click(shownBox.x + shownBox.width / 2, shownBox.y + shownBox.height / 2)

  await expect(page.getByTestId('sidebar-collapse')).toBeVisible()
  const shown = await page
    .locator('#app-sidebar')
    .evaluate((element) => element.hasAttribute('inert'))
  expect(shown).toBe(false)

  await page.getByRole('link', { name: 'Settings' }).click()
  await expect(page.getByTestId('sidebar-collapse')).toBeVisible()
  await page.getByTestId('sidebar-collapse').click()
  await expect(page.getByTestId('sidebar-expand')).toBeVisible()
  await page.getByTestId('sidebar-expand').click()
  await expect(page.getByTestId('sidebar-collapse')).toBeVisible()
})

test('the sidebar carries the Settings panes and Back to app (#676)', async ({ page }) => {
  await startFromFirstRun(page)

  const nav = page.getByRole('navigation', { name: 'Settings' })

  await page.locator('#app-sidebar').getByRole('link', { name: 'Settings' }).click()

  await expect(nav).toBeVisible()
  // The destination's rows are gone: one navigation surface, four panes and Back.
  await expect(page.locator('.app-source-list')).toHaveCount(0)
  await expect(nav.getByRole('link')).toHaveCount(4)
  await expect(nav.getByRole('link', { name: 'Profile' })).toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Profile')

  await nav.getByRole('link', { name: 'Allowance' }).click()

  await expect(page).toHaveURL(/#\/settings\/allowance$/)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Allowance')
  await expect(nav.getByRole('link', { name: 'Allowance' })).toHaveAttribute('aria-current', 'page')

  // A hash-history reload keeps the pane, and a window whose first address was Settings has no
  // destination behind it, so Back is Current.
  await page.reload()

  await expect(nav.getByRole('link', { name: 'Allowance' })).toHaveAttribute('aria-current', 'page')
  await nav.getByRole('button', { name: 'Back to app' }).click()

  await expect(page).toHaveURL(/#\/$/)
  await expect(page.locator('.app-source-list')).toBeVisible()

  // A pane opened out of Periods returns there, by history rather than by a second visit.
  const sourceList = page.locator('#app-sidebar')
  await sourceList.getByRole('link', { name: 'Periods' }).click()
  await sourceList.getByRole('link', { name: 'Settings' }).click()
  await expect(nav).toBeVisible()
  await nav.getByRole('button', { name: 'Back to app' }).click()

  await expect(page).toHaveURL(/#\/periods$/)
  await expect(sourceList.getByRole('link', { name: 'Periods' })).toHaveAttribute(
    'aria-current',
    'page'
  )
})

test('the Settings sidebar collapses to the 64 px rail under 1080 px', async ({ page }) => {
  await startFromFirstRun(page)
  await page.getByRole('link', { name: 'Settings' }).click()

  const sidebar = page.locator('#app-sidebar')

  // The wide end is emulated: a runner whose display is narrower than the window (CI's is 1024 px)
  // would otherwise open the app already in the rail, and the breakpoint is what this test is about.
  await page.setViewportSize({ width: 1280, height: 800 })
  await expect(sidebar).toHaveCSS('width', '220px')

  await page.setViewportSize({ width: 1000, height: 800 })

  // The rail is the width, not a second component: the Back row is icon-only but still named, and
  // the pane rows keep their accessible names as their labels are clipped.
  await expect(sidebar).toHaveCSS('width', '64px')
  await expect(sidebar.getByRole('button', { name: 'Back to app' })).toBeVisible()
  await expect(
    sidebar.getByRole('navigation', { name: 'Settings' }).getByRole('link', { name: 'Data' })
  ).toBeVisible()
})

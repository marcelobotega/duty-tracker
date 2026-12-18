import type { Locator, Page } from '@playwright/test'
import { fillDateField } from './support/date-field'
import { expect, test } from './support/fixtures'

/**
 * The compiled window's smoke test (#509), rewritten once against the design contract (#616): one
 * pass through the way a user arrives at a figure, and then the walk that hands it to MyHR.
 *
 * It runs against the bundle `pnpm package` wrote, on a throwaway user-data directory, and does what
 * a first run does — the wizard, the period sheet, a period, an incident, the `Earnings` segment and
 * one step of the report's walk. The figures are deterministic: 1 January 2024 is a Monday, the
 * profile the wizard writes keeps the seed's Mon–Fri 09:00–17:00 window and 0.06700 standby
 * percentage, and the incident is one weekday hour at 35%.
 *
 * Expected total, from the seed and the rate the wizard writes:
 * - standby: 12h × €100.00 × 160 × 0.06700 ÷ 100 = €128.64
 * - incident: 1h × €100.00 × 100% (overtime base) + 1h × €100.00 × 35% = €135.00
 * - grand total: €263.64
 *
 * The walk reads that answer in the form's order: the one standby day, then the overtime base line
 * and its allowance line, three entries in all.
 *
 * Two steps exist because happy-dom cannot prove them. The renderer suite mounts a sheet against a
 * stub of the native Popover API, so only a real Chromium puts the sheet in the top layer and
 * reports the browser's `toggle` event when it leaves again; `Escape` is the dismiss the app binds
 * to that surface, not a stub. The walk step is a real navigation between entries, not a rendered
 * assertion. The rest is smoke: a renderer that cannot write the profile, a migration that fails on
 * first launch, or an operation whose payload cannot cross IPC fails here before a release is
 * published. The wizard's own selectors are untouched (#504 owns its words and fields).
 */

interface PopoverToggleRecord {
  /** The last state the browser announced for the sheet that left the top layer. */
  popoverToggle?: string
}

/** Whether the browser has the element in the top layer: true only while `showPopover()` holds. */
function isInTopLayer(sheet: Locator): Promise<boolean> {
  return sheet.evaluate((element) => element.matches(':popover-open'))
}

/**
 * Records the browser's own `toggle` event on the sheet. The sheet unmounts as it closes, so
 * `:popover-open` cannot be read afterwards; this keeps the close observable.
 */
async function recordPopoverToggle(sheet: Locator): Promise<void> {
  await sheet.evaluate((element) => {
    element.addEventListener('toggle', (event: Event) => {
      const record = globalThis as unknown as PopoverToggleRecord

      record.popoverToggle = (event as Event & { newState?: string }).newState
    })
  })
}

function popoverToggle(page: Page): Promise<string | undefined> {
  return page.evaluate(() => (globalThis as unknown as PopoverToggleRecord).popoverToggle)
}

test('a packaged app takes a first run from the wizard to the walk', async ({ page }) => {
  await test.step('the first run starts at the wizard', async () => {
    await expect(page.getByRole('heading', { name: 'Welcome to Duty Tracker' })).toBeVisible()
  })

  await test.step('the wizard writes the profile and records the setup', async () => {
    await page.getByTestId('choose-fresh').click()
    await page.getByTestId('hourly-rate').fill('100.00')
    await page.getByTestId('save-fresh').click()

    // The home screen, not the wizard: the record landed and the shell replaced the first run.
    await expect(page.getByRole('button', { name: 'New period' })).toBeVisible()
    await expect(page.getByText('No on-call period yet')).toBeVisible()
  })

  await test.step('the period sheet opens in the top layer and Escape closes it', async () => {
    await page.getByRole('button', { name: 'New period' }).click()

    // The sheet's own element: `AppDialog` renders it as a manual popover, so the native Popover
    // API's top layer, not a z-index, is what puts it over the window.
    const sheet = page.getByRole('dialog')

    await expect(sheet).toBeVisible()
    await expect(sheet).toHaveAttribute('popover', 'manual')
    await expect.poll(() => isInTopLayer(sheet)).toBe(true)

    await recordPopoverToggle(sheet)
    await page.keyboard.press('Escape')

    await expect(sheet).toBeHidden()
    await expect.poll(() => popoverToggle(page)).toBe('closed')
  })

  await test.step('a period is created in the period sheet', async () => {
    await page.getByRole('button', { name: 'New period' }).click()

    await fillDateField(page, page.getByTestId('period-start'), {
      day: '01',
      month: '01',
      year: '2024',
      hour: '08',
      minute: '00'
    })
    await fillDateField(page, page.getByTestId('period-end'), {
      day: '01',
      month: '01',
      year: '2024',
      hour: '20',
      minute: '00'
    })

    await page.getByTestId('period-save').click()

    await expect(page).toHaveURL(/#\/oncall\/\d+$/)
    await expect(page.getByText('1 Jan 2024 08:00 → 1 Jan 2024 20:00')).toBeVisible()
  })

  await test.step('an incident is logged in that period', async () => {
    await page.getByTestId('log-incident').click()
    await page.getByTestId('incident-name').fill('Database failover')

    await fillDateField(page, page.getByTestId('incident-start'), {
      day: '01',
      month: '01',
      year: '2024',
      hour: '19',
      minute: '00'
    })
    await fillDateField(page, page.getByTestId('incident-end'), {
      day: '01',
      month: '01',
      year: '2024',
      hour: '20',
      minute: '00'
    })

    await page.getByTestId('incident-save').click()

    // The row is a designed display row; its name cell carries the incident's own words.
    const row = page.getByRole('row', { name: /Database failover/ })

    await expect(row).toContainText('Database failover')
    await expect(row).toContainText('1h overtime + 1h 35% allowance')
  })

  await test.step('the ledger row opens on a click anywhere and its `…` menu takes a real pointer', async () => {
    await page.getByRole('link', { name: 'Periods' }).click()
    await expect(page).toHaveURL(/#\/periods$/)

    const row = page.getByRole('row', { name: /1 Jan 2024 08:00/ })
    const trigger = row.getByRole('button', { name: /Actions for the period/ })

    await row.hover()
    await expect(trigger).toHaveCSS('opacity', '1')
    await trigger.click()

    const edit = page.getByRole('menuitem', { name: 'Edit…' })
    await expect(edit).toBeVisible()
    await page.mouse.move(0, 0)
    await expect(edit).toBeVisible()
    const box = await edit.boundingBox()
    expect(box).not.toBeNull()
    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2)
    await page.mouse.down()
    await page.mouse.up()

    const sheet = page.getByRole('dialog')
    await expect(sheet).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(sheet).toBeHidden()
    await expect(page).toHaveURL(/#\/periods$/)

    const endCell = row.getByText('1 Jan 2024 20:00')
    const endBox = await endCell.boundingBox()
    expect(endBox).not.toBeNull()
    await page.mouse.click(endBox!.x + endBox!.width / 2, endBox!.y + endBox!.height / 2)
    await expect(page).toHaveURL(/#\/oncall\/\d+$/)
  })

  await test.step('the Earnings segment answers the expected total', async () => {
    // The workspace's segments are a radio group, not links in a header.
    await page.getByRole('radio', { name: 'Earnings' }).click()

    await expect(page).toHaveURL(/#\/oncall\/\d+\/earnings$/)
    await expect(page.getByTestId('grand-total')).toContainText('€263.64')
  })

  await test.step('the Report segment opens the walk and one step moves to the next entry', async () => {
    await page.getByRole('radio', { name: 'Report' }).click()

    await expect(page).toHaveURL(/#\/oncall\/\d+\/report$/)

    await page.getByTestId('enter-in-myhr').click()

    const walk = page.getByTestId('report-walk')

    await expect(walk).toBeVisible()

    // Entry 1 is the one standby day; the walk reads the answer the segment already holds.
    await expect(page.getByTestId('walk-count')).toHaveText('Entry 1 of 3')
    await expect(page.getByTestId('walk-plan')).toHaveText('NL Allowances - Standby allowance')
    await expect(page.getByTestId('walk-option')).toHaveText('Monday-Saturday')
    await expect(page.getByTestId('walk-date')).toHaveText('1 Jan 2024')
    await expect(page.getByTestId('walk-hours')).toHaveText('12')

    // One step: `Next` advances the walk to the overtime base line.
    await page.getByTestId('walk-next').click()

    await expect(page.getByTestId('walk-count')).toHaveText('Entry 2 of 3')
    await expect(page.getByTestId('walk-plan')).toHaveText('NL Overtime Hours')
    await expect(page.getByTestId('walk-option')).toHaveText('Overtime hours')
    await expect(page.getByTestId('walk-date')).toHaveText('1 Jan 2024')
    await expect(page.getByTestId('walk-hours')).toHaveText('1')

    // Closing loses nothing: the walk holds no position, and the report behind it is unchanged.
    await page.keyboard.press('Escape')

    await expect(walk).toBeHidden()
  })
})

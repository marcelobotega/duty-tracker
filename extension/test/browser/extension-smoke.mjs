// Real-browser smoke for the unpacked extension: Chromium loads `extension/` and the content
// script mounts on a local fixture page standing in for MyHR. No live Oracle host, no account.
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const HERE = dirname(fileURLToPath(import.meta.url))
const EXT_DIR = resolve(HERE, '../..')
const FIXTURE_HTML = readFileSync(join(HERE, 'fixture.html'), 'utf8')
const MANIFEST = JSON.parse(readFileSync(join(EXT_DIR, 'manifest.json'), 'utf8'))
const MYHR_URL =
  'https://fa-evrw-saasfaprod1.fa.ocs.oraclecloud.com/hcmUI/faces/FuseWelcome'

// Same 4-row fixture the manual E2E suite loads through Paste JSON.
const REPORT = {
  periodId: 0,
  periodStart: '2026-01-05T00:00:00',
  periodEnd: '2026-01-12T00:00:00',
  standbyLines: [
    { date: '2026-01-05', dayLabel: 'Monday', hours: 24, rateType: 'WEEKDAY_SATURDAY' },
    { date: '2026-01-06', dayLabel: 'Tuesday', hours: 24, rateType: 'SUNDAY_HOLIDAY' }
  ],
  overtimeLines: [
    { date: '2026-01-07', isAllowanceEntry: false, allowancePercentage: null, hours: 2 },
    { date: '2026-01-08', isAllowanceEntry: true, allowancePercentage: 50, hours: 1.5 }
  ]
}

const profileDir = mkdtempSync(join(tmpdir(), 'dt-extension-smoke-'))
const failures = []

async function step(name, fn) {
  try {
    await fn()
    console.log(`ok   ${name}`)
  } catch (err) {
    failures.push(`${name}: ${err.message}`)
    console.log(`FAIL ${name}: ${err.message}`)
  }
}

let context
try {
  context = await chromium.launchPersistentContext(profileDir, {
    channel: 'chromium',
    headless: true,
    args: [`--disable-extensions-except=${EXT_DIR}`, `--load-extension=${EXT_DIR}`]
  })
  // Serve the fixture at the real host URL so the manifest's content-script match fires.
  await context.route('https://fa-evrw-saasfaprod1.fa.ocs.oraclecloud.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: FIXTURE_HTML })
  )

  const page = await context.newPage()
  const pageErrors = []
  const consoleErrors = []
  page.on('pageerror', (err) => pageErrors.push(err.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text())
  })
  await page.goto(MYHR_URL, { waitUntil: 'domcontentloaded' })

  const shadow = (fn, arg) =>
    page.evaluate(
      ([fnSource, argValue]) => {
        const host = document.getElementById('duty-tracker-myhr-host')
        const sr = host && host.shadowRoot
        if (!sr) return null
        return new Function('sr', 'arg', `return (${fnSource})(sr, arg)`)(sr, argValue)
      },
      [fn.toString(), arg]
    )

  await step('content script mounts the panel in a shadow root', async () => {
    await page.waitForSelector('#duty-tracker-myhr-host', { state: 'attached' })
    const mounted = await page.evaluate(() => {
      const host = document.getElementById('duty-tracker-myhr-host')
      return Boolean(host && host.shadowRoot && host.shadowRoot.querySelector('.shell'))
    })
    assert.equal(mounted, true, 'panel shell did not mount inside the shadow root')
  })

  await step('version badge matches manifest.json', async () => {
    const badge = await shadow((sr) => sr.querySelector('.badge-version')?.textContent?.trim())
    assert.equal(badge, `v${MANIFEST.version}`)
  })

  await step('Paste JSON loads the 4-row fixture', async () => {
    await page.locator('#btn-toggle-paste').click()
    await page.locator('#paste-input').fill(JSON.stringify(REPORT))
    await page.locator('#btn-parse-json').click()
    await page.waitForFunction(() => {
      const sr = document.getElementById('duty-tracker-myhr-host')?.shadowRoot
      if (!sr) return false
      const rows = Array.from(sr.querySelectorAll('#import-tbody tr')).filter(
        (tr) => tr.querySelector('td') && !tr.querySelector('td.empty')
      )
      return rows.length === 4
    })
    const summary = await shadow((sr) => sr.getElementById('import-summary').textContent)
    assert.match(summary, /Selected:\s*4\/4/)
    const errorShown = await shadow(
      (sr) => sr.getElementById('error-banner').style.display !== 'none'
    )
    assert.equal(errorShown, false, 'an import error banner was shown')
  })

  await step('filter pills narrow and restore the rows', async () => {
    const rowCount = () =>
      shadow(
        (sr) =>
          Array.from(sr.querySelectorAll('#import-tbody tr')).filter(
            (tr) => tr.querySelector('td') && !tr.querySelector('td.empty')
          ).length
      )
    await page.locator('.filter-pill[data-filter="standby"]').click()
    await page.waitForFunction(() => {
      const sr = document.getElementById('duty-tracker-myhr-host').shadowRoot
      const rows = Array.from(sr.querySelectorAll('#import-tbody tr')).filter(
        (tr) => tr.querySelector('td') && !tr.querySelector('td.empty')
      )
      return rows.length === 2
    })
    assert.equal(await rowCount(), 2)
    await page.locator('.filter-pill[data-filter="all"]').click()
    await page.waitForFunction(() => {
      const sr = document.getElementById('duty-tracker-myhr-host').shadowRoot
      const rows = Array.from(sr.querySelectorAll('#import-tbody tr')).filter(
        (tr) => tr.querySelector('td') && !tr.querySelector('td.empty')
      )
      return rows.length === 4
    })
    assert.equal(await rowCount(), 4)
  })

  await step('collapse and expand toggle the shell', async () => {
    await page.locator('#btn-collapse').click()
    await page.waitForFunction(() => {
      const sr = document.getElementById('duty-tracker-myhr-host').shadowRoot
      return sr.querySelector('.shell').classList.contains('is-collapsed')
    })
    await page.locator('#btn-collapse').click()
    await page.waitForFunction(() => {
      const sr = document.getElementById('duty-tracker-myhr-host').shadowRoot
      return !sr.querySelector('.shell').classList.contains('is-collapsed')
    })
  })

  await step('no page errors were raised', async () => {
    assert.deepEqual(pageErrors, [])
  })

  if (consoleErrors.length > 0) {
    console.log(`note: console errors observed: ${consoleErrors.join(' | ')}`)
  }
} finally {
  if (context) await context.close()
  rmSync(profileDir, { recursive: true, force: true })
}

if (failures.length > 0) {
  console.error(`\n${failures.length} browser check(s) failed`)
  process.exitCode = 1
} else {
  console.log('\nbrowser smoke passed')
}

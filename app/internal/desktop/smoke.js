/*
 * The in-app launch smoke (#769). Injected into the real WKWebView after the production page
 * loads; it drives window.api (the renderer bridge adapter over generated bindings) and reports
 * the outcome back to the Go shell through one smoke:result event.
 *
 * The flow matches the packaged launch smoke: first-run wizard -> a period -> an incident ->
 * the earnings total EUR 263.64 -> the MyHR report walk's first step. The figures are
 * deterministic: 1 January 2024 is a Monday, the profile keeps the seed's Mon-Fri 09:00-17:00
 * window and 0.06700/0.08400 standby percentages, and the incident is one weekday hour at 35%.
 */
const STANDBY_RATE_TYPES = ['WEEKDAY_SATURDAY', 'SUNDAY_HOLIDAY']
const STANDBY_OPTIONS = {
  WEEKDAY_SATURDAY: 'Monday-Saturday',
  SUNDAY_HOLIDAY: 'Sunday/Holiday'
}
const MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'
]

const sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds))

function plainDecimal(text) {
  const value = String(text)
  if (!value.includes('.')) return value
  let end = value.length
  while (end > 0 && value[end - 1] === '0') end--
  const trimmed = value.slice(0, end)
  return trimmed.endsWith('.') ? trimmed.slice(0, -1) : trimmed
}

function formatDate(date) {
  const [year, month, day] = String(date).split('-').map(Number)
  return `${day} ${MONTHS[month - 1]} ${year}`
}

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

async function operation(name, call) {
  let result
  try {
    result = await call()
  } catch (error) {
    const reason = error && error.message ? error.message : String(error)
    throw new Error(`${name} threw: ${reason}`)
  }
  if (!result || result.ok !== true) {
    const failure = result && result.error
      ? result.error
      : { code: 'UNKNOWN', message: 'malformed result envelope' }
    throw new Error(`${name} failed (${failure.code}): ${failure.message}`)
  }
  return result.data
}

async function report(stages, details, outcome) {
  const payload = {
    ok: outcome.ok,
    stage: outcome.stage,
    message: outcome.message || '',
    stages: stages.slice(),
    details
  }
  try {
    await fetch('/wails/runtime', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        object: 3,
        method: 0,
        args: { name: 'smoke:result', data: payload }
      })
    })
  } catch (error) {
    // The shell times out and exits non-zero if the result event never arrives.
    console.error('[smoke] could not deliver the result event', error)
  }
}

async function waitForApp() {
  const deadline = Date.now() + 20000
  while (Date.now() < deadline) {
    const screen = document.querySelector(
      '[data-test="choose-fresh"], [data-test="titlebar-band"]'
    )
    if (window.api && screen) break
    await sleep(100)
  }
}

async function prepareProfile(statusBefore, profile, details) {
  if (statusBefore.completed) {
    // A pre-existing database keeps its rows; normalise the profile values the figure depends
    // on before writing, while proving the existing profile was readable first.
    details.existingProfileId = profile.id
    await operation('profile:update', () =>
      window.api.profile.update({
        workingDays: ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY'],
        workStartTime: '09:00:00',
        workEndTime: '17:00:00',
        hourlyRate: '100.00',
        standbyWeekdaySaturdayPercentage: '0.06700',
        standbyWeekdaySundayHolidayPercentage: '0.08400'
      })
    )
    return 'wizard-profile-normalised'
  }

  await operation('profile:update', () =>
    window.api.profile.update({
      workingDays: profile.workingDays,
      workStartTime: profile.workStartTime,
      workEndTime: profile.workEndTime,
      hourlyRate: '100.00'
    })
  )
  return 'wizard-profile-saved'
}

function assertEarnings(earnings) {
  assert(
    earnings.grandTotal === '263.64',
    `earnings grandTotal ${earnings.grandTotal} does not equal 263.64`
  )
  assert(
    earnings.standbyLines.length === 1 && earnings.standbyLines[0].amount === '128.64',
    `standby earnings do not equal 128.64: ${JSON.stringify(earnings.standbyLines)}`
  )
  assert(
    earnings.incidentLines.length === 1 && earnings.incidentLines[0].subtotal === '135.00',
    `incident earnings do not equal 135.00: ${JSON.stringify(earnings.incidentLines)}`
  )
}

function assertReportShape(reportData, incident) {
  assert(
    reportData.incidentCount === 1 &&
      reportData.incidentIds.length === 1 &&
      reportData.incidentIds[0] === incident.id,
    'the report did not include the logged incident'
  )
  assert(
    reportData.standbyLines.length === 1,
    `report standby lines = ${reportData.standbyLines.length}, want 1`
  )
  assert(
    reportData.overtimeLines.length === 2,
    `report overtime lines = ${reportData.overtimeLines.length}, want 2`
  )
}

function buildWalkEntries(reportData) {
  return [
    ...STANDBY_RATE_TYPES.flatMap((rateType) =>
      reportData.standbyLines
        .filter((line) => line.rateType === rateType)
        .sort((left, right) => left.date.localeCompare(right.date))
        .map((line) => ({
          plan: 'NL Allowances - Standby allowance',
          option: STANDBY_OPTIONS[rateType],
          date: formatDate(line.date),
          hours: plainDecimal(line.hours)
        }))
    ),
    ...reportData.overtimeLines.map((line) => ({
      plan: 'NL Overtime Hours',
      option: line.isAllowanceEntry && line.allowancePercentage !== null
        ? `Extra Hours ${plainDecimal(line.allowancePercentage)}% · Hours overtime all ${plainDecimal(line.allowancePercentage)}%`
        : 'Overtime hours',
      date: formatDate(line.date),
      hours: plainDecimal(line.hours)
    }))
  ]
}

function assertWalkEntry(entry, label, want) {
  assert(
    entry.plan === want.plan &&
      entry.option === want.option &&
      entry.date === want.date &&
      entry.hours === want.hours,
    `walk entry ${label} = ${JSON.stringify(entry)}`
  )
}

async function runSmoke() {
  const stages = []
  const details = {}

  let currentStage = 'window-ready'

  try {
    await waitForApp()
    assert(window.api, 'the renderer bridge adapter was not installed on window.api')
    assert(
      document.querySelector('[data-test="choose-fresh"], [data-test="titlebar-band"]'),
      'the renderer did not mount the first-run wizard or the app shell'
    )
    stages.push(currentStage)

    currentStage = 'setup'
    const statusBefore = await operation('setup:status', () => window.api.setup.status())
    details.existingDatabase = statusBefore.completed === true

    const profile = await operation('profile:get', () => window.api.profile.get())
    assert(profile && profile.id > 0, 'profile:get returned no engineer profile')
    stages.push(statusBefore.completed ? 'existing-data-readable' : 'wizard-profile-read')

    const profileStage = await prepareProfile(statusBefore, profile, details)
    stages.push(profileStage)

    const statusAfter = await operation('setup:complete', () => window.api.setup.complete())
    assert(statusAfter.completed === true, 'setup:complete did not record completion')
    stages.push('wizard-completed')

    currentStage = 'update-status'
    const updateStatus = await operation('updates:status', () => window.api.updates.status())
    assert(
      updateStatus && typeof updateStatus.currentVersion === 'string' && updateStatus.currentVersion.length > 0,
      'updates:status returned no current version'
    )
    assert(updateStatus.state === 'idle', 'updates:status did not start idle in smoke mode')
    assert(updateStatus.automatic === true, 'updates:status did not report automatic checks on by default')
    stages.push(currentStage)

    currentStage = 'period-created'
    const period = await operation('onCallPeriods:create', () =>
      window.api.onCallPeriods.create({
        startDateTime: '2024-01-01T08:00',
        endDateTime: '2024-01-01T20:00'
      })
    )
    assert(Number.isInteger(period.id) && period.id > 0, 'onCallPeriods:create returned no id')
    details.periodId = period.id
    stages.push(currentStage)

    currentStage = 'incident-logged'
    const incident = await operation('incidents:log', () =>
      window.api.incidents.log({
        onCallPeriodId: period.id,
        name: 'Database failover',
        startDateTime: '2024-01-01T19:00',
        endDateTime: '2024-01-01T20:00'
      })
    )
    assert(incident.onCallPeriodId === period.id, 'incidents:log attached to the wrong period')
    details.incidentId = incident.id
    stages.push(currentStage)

    currentStage = 'earnings-total'
    const earnings = await operation('onCallPeriods:getEarnings', () =>
      window.api.onCallPeriods.getEarnings({ id: period.id })
    )
    details.grandTotal = earnings.grandTotal
    assertEarnings(earnings)
    stages.push(currentStage)

    currentStage = 'report-walk-step'
    const reportData = await operation('onCallPeriods:getReport', () =>
      window.api.onCallPeriods.getReport({ id: period.id })
    )
    assertReportShape(reportData, incident)

    const entries = buildWalkEntries(reportData)

    assert(entries.length === 3, `report walk entries = ${entries.length}, want 3`)
    assertWalkEntry(entries[0], '1', {
      plan: 'NL Allowances - Standby allowance',
      option: 'Monday-Saturday',
      date: '1 Jan 2024',
      hours: '12'
    })
    assertWalkEntry(entries[1], '2', {
      plan: 'NL Overtime Hours',
      option: 'Overtime hours',
      date: '1 Jan 2024',
      hours: '1'
    })
    details.walkFirst = entries[0]
    details.walkStep = entries[1]
    stages.push(currentStage)

    await report(stages, details, {
      ok: true,
      stage: 'complete',
      message: 'wizard, period, incident, earnings and report walk passed'
    })
  } catch (error) {
    const message = error && error.message ? error.message : String(error)
    try {
      await report(stages, details, { ok: false, stage: currentStage, message })
    } catch (reportError) {
      // The shell times out and exits non-zero if the result event cannot be delivered.
      console.error('[smoke] could not report failure', reportError)
    }
  }
}

runSmoke().catch((error) => {
  console.error('[smoke] smoke flow crashed', error)
})

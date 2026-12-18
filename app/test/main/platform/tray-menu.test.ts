import type { MenuItemConstructorOptions } from 'electron'
import { describe, expect, it, vi } from 'vitest'
import {
  formatMoment,
  trayStatusLabel,
  trayStatusToolTip,
  trayMenuTemplate,
  type TrayMenuActions
} from '../../../src/main/platform/tray-menu'
import type { CurrentOnCall } from '../../../src/main/usecase/on-call-period'

const PERIOD = {
  id: 7,
  startDateTime: '2026-01-05T14:00',
  endDateTime: '2026-01-12T14:00',
  createdAt: '2026-01-01T10:00'
}

const ACTIVE: CurrentOnCall = { status: 'active', period: PERIOD }
const SCHEDULED: CurrentOnCall = { status: 'scheduled', period: PERIOD }
const NONE: CurrentOnCall = { status: 'none', period: null }

function actions(): TrayMenuActions {
  return {
    openApp: vi.fn(),
    logIncident: vi.fn(),
    report: vi.fn(),
    checkForUpdates: vi.fn(),
    quit: vi.fn()
  }
}

function row(
  template: readonly MenuItemConstructorOptions[],
  label: string
): MenuItemConstructorOptions {
  const found = template.find((item) => item.label === label)

  if (found === undefined) {
    throw new Error(`the menu has no "${label}" row`)
  }

  return found
}

describe('the tray menu', () => {
  it('names the end of an active duty and the start of a scheduled one', () => {
    expect(trayStatusLabel(ACTIVE)).toBe('On call until 12 Jan 14:00')
    expect(trayStatusLabel(SCHEDULED)).toBe('On call from 05 Jan 14:00')
    expect(trayStatusLabel(NONE)).toBe('No on-call period')
  })

  it('formats a stored minute without consulting a time zone', () => {
    expect(formatMoment('2026-01-05T14:00')).toBe('05 Jan 14:00')
  })

  it('puts the status above the actions and names the app in the tooltip', () => {
    const template = trayMenuTemplate(ACTIVE, actions())

    expect(template[0]).toMatchObject({ label: 'On call until 12 Jan 14:00', enabled: false })
    expect(trayStatusToolTip(ACTIVE)).toBe('Duty Tracker — On call until 12 Jan 14:00')
  })

  it('offers the five actions the ticket names, in a stable order', () => {
    const template = trayMenuTemplate(ACTIVE, actions())
    const labels = template.flatMap((item) => (item.type === 'separator' ? [] : [item.label]))

    expect(labels).toEqual([
      'On call until 12 Jan 14:00',
      'Open Duty Tracker',
      'Log incident',
      'Open report',
      'Check for Updates…',
      'Quit Duty Tracker'
    ])
  })

  it('logs an incident for any current period, active or scheduled', () => {
    const handlers = actions()
    const template = trayMenuTemplate(ACTIVE, handlers)

    row(template, 'Log incident').click?.({} as never, undefined, {} as never)

    expect(handlers.logIncident).toHaveBeenCalledWith(7)
    row(trayMenuTemplate(SCHEDULED, handlers), 'Log incident').click?.(
      {} as never,
      undefined,
      {} as never
    )
    expect(handlers.logIncident).toHaveBeenCalledTimes(2)
    expect(row(trayMenuTemplate(SCHEDULED, handlers), 'Log incident').enabled).toBe(true)
    expect(row(trayMenuTemplate(NONE, handlers), 'Log incident').enabled).toBe(false)
  })

  it('opens the report for the current period, and refuses when there is none', () => {
    const handlers = actions()

    row(trayMenuTemplate(ACTIVE, handlers), 'Open report').click?.(
      {} as never,
      undefined,
      {} as never
    )
    expect(handlers.report).toHaveBeenCalledWith(7)

    expect(row(trayMenuTemplate(SCHEDULED, handlers), 'Open report').enabled).toBe(true)
    expect(row(trayMenuTemplate(NONE, handlers), 'Open report').enabled).toBe(false)
  })

  it('wires open, check and quit', () => {
    const handlers = actions()
    const template = trayMenuTemplate(ACTIVE, handlers)

    row(template, 'Open Duty Tracker').click?.({} as never, undefined, {} as never)
    row(template, 'Check for Updates…').click?.({} as never, undefined, {} as never)
    row(template, 'Quit Duty Tracker').click?.({} as never, undefined, {} as never)

    expect(handlers.openApp).toHaveBeenCalledOnce()
    expect(handlers.checkForUpdates).toHaveBeenCalledOnce()
    expect(handlers.quit).toHaveBeenCalledOnce()
  })
})

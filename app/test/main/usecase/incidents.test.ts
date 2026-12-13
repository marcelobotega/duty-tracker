import { describe, expect, it, vi } from 'vitest'
import { fixedClock } from '../../../src/main/domain/clock'
import {
  IncidentNotFoundError,
  IncidentOverlapError,
  InvalidIncidentError
} from '../../../src/main/domain/errors'
import type { PeriodRow } from '../../../src/main/usecase/on-call-period'
import {
  deleteIncident,
  getIncident,
  logIncident,
  listIncidents,
  type IncidentRow,
  updateIncident
} from '../../../src/main/usecase/incident'

/** 13:00Z is 14:00 in Amsterdam, the minute every created row is stamped with. */
const CLOCK = fixedClock('2026-01-05T13:00:00Z')
const STAMP = '2026-01-05T14:00'
const API_STAMP = '2026-01-05T14:00:00'

const PERIOD: PeriodRow = {
  id: 1,
  startDateTime: '2025-12-01T14:00',
  endDateTime: '2025-12-08T14:00',
  createdAt: '2025-12-01T09:00'
}

const ROW: IncidentRow = {
  id: 7,
  onCallPeriodId: PERIOD.id,
  name: 'INC-1981 Users cannot order picanha',
  startDateTime: '2025-12-02T02:00',
  endDateTime: '2025-12-02T04:00',
  createdAt: '2025-12-02T09:00'
}

/** The row as the operation answers it: the store's minute, in the wire text. */
const RESPONSE = {
  id: ROW.id,
  onCallPeriodId: ROW.onCallPeriodId,
  name: ROW.name,
  startDateTime: '2025-12-02T02:00:00',
  endDateTime: '2025-12-02T04:00:00',
  createdAt: '2025-12-02T09:00:00'
}

const LOGGED = {
  onCallPeriodId: PERIOD.id,
  name: 'INC-1982 Checkout is down',
  startDateTime: '2025-12-03T20:00',
  endDateTime: '2025-12-03T22:00'
}

/** A period store holding `found`, or an empty one when null is passed (not a default argument). */
const periods = (found: PeriodRow | null = PERIOD) => ({
  findById: vi.fn((id: number) => (found !== null && id === found.id ? found : undefined))
})

describe('the incident use cases', () => {
  describe('logIncident', () => {
    function store(created: IncidentRow = { id: 8, ...LOGGED, createdAt: STAMP }) {
      return {
        create: vi.fn(() => created),
        existsOverlapping: vi.fn(() => false)
      }
    }

    it('stamps the row with the business clock and answers the API’s text', () => {
      const incidents = store()
      const log = logIncident(periods(), incidents, CLOCK)

      expect(log(LOGGED)).toEqual({
        id: 8,
        ...LOGGED,
        startDateTime: '2025-12-03T20:00:00',
        endDateTime: '2025-12-03T22:00:00',
        createdAt: API_STAMP
      })
      // The store keeps the minute; the response writes the seconds.
      expect(incidents.create).toHaveBeenCalledWith({ ...LOGGED, createdAt: STAMP })
    })

    it('accepts an incident wholly inside working hours, which is the calculation’s refusal', () => {
      // 09:00–17:00 on a Monday: the log validator never asked about working hours.
      const log = logIncident(periods(), store(), CLOCK)

      expect(() =>
        log({
          onCallPeriodId: PERIOD.id,
          name: 'INC-1983 Users cannot log in',
          startDateTime: '2025-12-01T15:00',
          endDateTime: '2025-12-01T16:00'
        })
      ).not.toThrow()
    })

    it('refuses an overlap with the period it writes to, and stores nothing', () => {
      const incidents = store()
      incidents.existsOverlapping.mockReturnValue(true)
      const log = logIncident(periods(), incidents, CLOCK)

      expect(() => log(LOGGED)).toThrow(new IncidentOverlapError())
      expect(incidents.existsOverlapping).toHaveBeenCalledWith(
        PERIOD.id,
        LOGGED.startDateTime,
        LOGGED.endDateTime,
        null
      )
      expect(incidents.create).not.toHaveBeenCalled()
    })

    it('answers the field rules before it looks the period up', () => {
      // app validated the name, the future and the ordering first, so a request that is wrong twice
      // answers the field rule — the message a golden fixture compares.
      const missing = periods(null)
      const incidents = store()
      const log = logIncident(missing, incidents, CLOCK)

      expect(() =>
        log({ ...LOGGED, name: '  ', startDateTime: '2026-01-06T10:00', endDateTime: '2026-01-06T12:00' })
      ).toThrow(new InvalidIncidentError('name is required'))
      expect(missing.findById).not.toHaveBeenCalled()
    })

    it('reports a missing period with app’s message, before it asks about overlaps', () => {
      const incidents = store()
      const log = logIncident(periods(null), incidents, CLOCK)

      expect(() => log(LOGGED)).toThrow(new InvalidIncidentError('Period not found'))
      expect(incidents.existsOverlapping).not.toHaveBeenCalled()
    })

    it('refuses a period id that is not positive', () => {
      const incidents = store()
      const log = logIncident(periods(), incidents, CLOCK)

      expect(() => log({ ...LOGGED, onCallPeriodId: 0 })).toThrow(
        new InvalidIncidentError('onCallPeriodId must be a positive number')
      )
      expect(incidents.create).not.toHaveBeenCalled()
    })

    it('refuses a window that is not inside the period', () => {
      const log = logIncident(periods(), store(), CLOCK)

      expect(() => log({ ...LOGGED, startDateTime: '2025-11-30T20:00' })).toThrow(
        new InvalidIncidentError('Incident startDateTime must be within the on-call period')
      )
    })
  })

  describe('getIncident', () => {
    it('answers the stored row in the API’s text', () => {
      const get = getIncident({ findById: () => ROW })

      expect(get({ id: ROW.id })).toEqual(RESPONSE)
    })

    it('reports a missing incident with its id', () => {
      const get = getIncident({ findById: () => undefined })

      expect(() => get({ id: 42 })).toThrow(new IncidentNotFoundError(42))
    })

    it('refuses an id that is not positive before it looks the row up', () => {
      const findById = vi.fn(() => ROW)

      expect(() => getIncident({ findById })({ id: 0 })).toThrow(
        new InvalidIncidentError('Incident id must be a positive number')
      )
      expect(findById).not.toHaveBeenCalled()
    })
  })

  describe('listIncidents', () => {
    function reader(rows: readonly IncidentRow[] = [ROW]) {
      return {
        findPage: vi.fn(() => [...rows]),
        count: vi.fn(() => rows.length)
      }
    }

    it('pages the app default: startDateTime ASC, with no id tie-breaker', () => {
      // The period list adds `id ASC` because its controller did; the incident controller never did,
      // so this one does not either.
      const incidents = reader()
      const list = listIncidents(incidents)

      expect(list({})).toEqual({
        content: [RESPONSE],
        page: 0,
        size: 20,
        totalElements: 1,
        totalPages: 1
      })
      expect(incidents.findPage).toHaveBeenCalledWith({
        limit: 20,
        offset: 0,
        sorts: [{ field: 'startDateTime', direction: 'ASC' }],
        onCallPeriodId: null
      })
    })

    it('filters by period when the query names one, and passes the page through', () => {
      const incidents = reader()
      const list = listIncidents(incidents)

      list({ onCallPeriodId: PERIOD.id, page: 1, size: 5, sort: '-endDateTime' })

      expect(incidents.findPage).toHaveBeenCalledWith({
        limit: 5,
        offset: 5,
        sorts: [{ field: 'endDateTime', direction: 'DESC' }],
        onCallPeriodId: PERIOD.id
      })
      expect(incidents.count).toHaveBeenCalledWith(PERIOD.id)
    })

    it('answers the app pagination messages for a sort outside the whitelist', () => {
      const list = listIncidents(reader())

      expect(() => list({ sort: 'start_date_time' })).toThrow(
        /Unknown sort field 'start_date_time'\. Allowed fields: \[createdAt, endDateTime, id, name, onCallPeriodId, startDateTime\]\./
      )
    })
  })

  describe('updateIncident', () => {
    const EDIT = {
      id: ROW.id,
      name: 'INC-1981 Users cannot order picanha (escalated)',
      startDateTime: '2025-12-02T01:00',
      endDateTime: '2025-12-02T05:00'
    }

    function store() {
      let current: IncidentRow | undefined = ROW

      return {
        findById: vi.fn(() => current),
        update: vi.fn((_id: number, values: Partial<IncidentRow>) => {
          current = current === undefined ? undefined : { ...current, ...values }

          return true
        }),
        existsOverlapping: vi.fn(() => false)
      }
    }

    it('rewrites the name and the window, keeping the period and the creation time', () => {
      const incidents = store()

      expect(updateIncident(incidents, periods(), CLOCK)(EDIT)).toEqual({
        onCallPeriodId: PERIOD.id,
        ...EDIT,
        startDateTime: '2025-12-02T01:00:00',
        endDateTime: '2025-12-02T05:00:00',
        createdAt: RESPONSE.createdAt
      })
      expect(incidents.update).toHaveBeenCalledWith(ROW.id, {
        name: EDIT.name,
        startDateTime: EDIT.startDateTime,
        endDateTime: EDIT.endDateTime
      })
    })

    it('keeps the sub-minute part of a stored row whose minute did not move', () => {
      // The store keeps fractions. The edit form shows whole minutes and sends back the minute it
      // shows; writing that would erase the fraction.
      const stored: IncidentRow = {
        ...ROW,
        startDateTime: '2025-12-02T02:00:37.527185',
        endDateTime: '2025-12-02T04:00:37.527185'
      }
      const incidents = {
        ...store(),
        findById: vi.fn(() => stored)
      }

      updateIncident(incidents, periods(), CLOCK)({
        ...EDIT,
        startDateTime: '2025-12-02T02:00',
        endDateTime: '2025-12-02T05:00'
      })

      expect(incidents.update).toHaveBeenCalledWith(ROW.id, {
        name: EDIT.name,
        // The start did not move, so the stored text stands; the end did, so it is written.
        startDateTime: '2025-12-02T02:00:37.527185',
        endDateTime: '2025-12-02T05:00'
      })
    })

    it('excludes the row under update from the overlap query, so it may keep its own range', () => {
      const incidents = store()

      updateIncident(incidents, periods(), CLOCK)({ ...EDIT, startDateTime: ROW.startDateTime, endDateTime: ROW.endDateTime })

      expect(incidents.existsOverlapping).toHaveBeenCalledWith(
        PERIOD.id,
        ROW.startDateTime,
        ROW.endDateTime,
        ROW.id
      )
    })

    it('refuses an overlap with another incident', () => {
      const incidents = store()
      incidents.existsOverlapping.mockReturnValue(true)

      expect(() => updateIncident(incidents, periods(), CLOCK)(EDIT)).toThrow(
        new IncidentOverlapError()
      )
      expect(incidents.update).not.toHaveBeenCalled()
    })

    it('reports a missing incident before it validates the values', () => {
      // The row lookup follows the id check.
      const incidents = { ...store(), findById: vi.fn(() => undefined) }

      expect(() => updateIncident(incidents, periods(), CLOCK)({ ...EDIT, name: '' })).toThrow(
        new IncidentNotFoundError(ROW.id)
      )
    })

    it('reports a missing period with app’s update message', () => {
      expect(() => updateIncident(store(), periods(null), CLOCK)(EDIT)).toThrow(
        new InvalidIncidentError('On-call period not found')
      )
    })

    it('refuses an id that is not positive', () => {
      expect(() => updateIncident(store(), periods(), CLOCK)({ ...EDIT, id: 0 })).toThrow(
        new InvalidIncidentError('Incident id must be a positive number')
      )
    })
  })

  describe('deleteIncident', () => {
    it('reports a missing incident with its id, and deletes nothing', () => {
      const deleteById = vi.fn(() => false)
      const remove = deleteIncident({ findById: () => undefined, deleteById })

      expect(() => remove({ id: 42 })).toThrow(new IncidentNotFoundError(42))
      expect(deleteById).not.toHaveBeenCalled()
    })

    it('deletes the row and answers nothing', () => {
      const deleteById = vi.fn(() => true)
      const remove = deleteIncident({ findById: () => ROW, deleteById })

      expect(remove({ id: ROW.id })).toBeUndefined()
      expect(deleteById).toHaveBeenCalledWith(ROW.id)
    })

    it('refuses an id that is not positive', () => {
      const deleteById = vi.fn(() => true)
      const remove = deleteIncident({ findById: () => ROW, deleteById })

      expect(() => remove({ id: -1 })).toThrow(
        new InvalidIncidentError('Incident id must be a positive number')
      )
    })
  })
})

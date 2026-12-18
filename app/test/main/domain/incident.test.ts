import { describe, expect, it } from 'vitest'
import { InvalidIncidentError } from '../../../src/main/domain/errors'
import {
  validateIncidentFields,
  validateIncidentWindow,
  type IncidentWindow,
  type PeriodWindow
} from '../../../src/main/domain/incident'
import { parseLocalDateTime, type LocalDateTime } from '../../../src/main/domain/local-date-time'

const PERIOD: PeriodWindow = {
  startDateTime: parseLocalDateTime('2025-12-01T00:00'),
  endDateTime: parseLocalDateTime('2025-12-02T00:00')
}

const incident = (
  start: string,
  end: string,
  name = 'INC-1981 Users cannot order picanha'
): IncidentWindow => ({
  name,
  startDateTime: parseLocalDateTime(start),
  endDateTime: parseLocalDateTime(end)
})

/** The error a refused incident answers with, so each case can assert the app message. */
function refusal(work: () => void): unknown {
  try {
    work()
  } catch (error) {
    return error
  }

  throw new Error('expected the incident to be refused')
}

const IN_PERIOD = incident('2025-12-01T10:00', '2025-12-01T12:00')

describe('validateIncidentFields', () => {
  it('accepts an incident wholly inside working hours, which is a calculation-time refusal', () => {
    // The app log validator never asked about working hours: the incident is a valid row, and the
    // overtime calculation is what refuses it. `overtime-during-working-hours-is-refused` pins the
    // other half of that rule.
    expect(() => validateIncidentFields(IN_PERIOD)).not.toThrow()
  })

  it('requires a name that is not blank', () => {
    expect(refusal(() => validateIncidentFields(incident('2025-12-01T10:00', '2025-12-01T12:00', '')))).toEqual(
      new InvalidIncidentError('name is required')
    )
    expect(
      refusal(() => validateIncidentFields(incident('2025-12-01T10:00', '2025-12-01T12:00', '   ')))
    ).toMatchObject({ code: 'INVALID_INCIDENT', message: 'name is required' })
  })

  it('accepts a window in the future: there is no future rule', () => {
    expect(
      () => validateIncidentFields(incident('2026-01-05T14:01', '2026-01-06T15:00'))
    ).not.toThrow()
  })

  it('refuses an end that does not come after the start', () => {
    for (const end of ['2025-12-01T12:00', '2025-12-01T11:00']) {
      expect(
        refusal(() => validateIncidentFields(incident('2025-12-01T12:00', end)))
      ).toMatchObject({
        message: 'Incident endDateTime must be at least 1 minute after startDateTime'
      })
    }
  })
})

describe('validateIncidentWindow', () => {
  it('accepts a window that sits on either edge of the period', () => {
    // The period's bounds are inclusive: both comparisons accept the edge.
    expect(() =>
      validateIncidentWindow(
        parseLocalDateTime('2025-12-01T00:00'),
        parseLocalDateTime('2025-12-02T00:00'),
        PERIOD
      )
    ).not.toThrow()
  })

  it('refuses a start before or after the period', () => {
    for (const start of ['2025-11-30T23:59', '2025-12-02T00:01']) {
      expect(
        refusal(() =>
          validateIncidentWindow(
            parseLocalDateTime(start),
            parseLocalDateTime('2025-12-02T00:00'),
            PERIOD
          )
        )
      ).toMatchObject({ message: 'Incident startDateTime must be within the on-call period' })
    }
  })

  it('refuses an end before or after the period', () => {
    for (const end of ['2025-11-30T23:59', '2025-12-02T00:01']) {
      expect(
        refusal(() =>
          validateIncidentWindow(parseLocalDateTime('2025-12-01T00:00'), parseLocalDateTime(end), PERIOD)
        )
      ).toMatchObject({ message: 'Incident endDateTime must be within the on-call period' })
    }
  })

  it('answers the start rule first when both ends are outside', () => {
    expect(
      refusal(() =>
        validateIncidentWindow(
          parseLocalDateTime('2025-11-30T00:00') as LocalDateTime,
          parseLocalDateTime('2025-12-03T00:00'),
          PERIOD
        )
      )
    ).toMatchObject({ message: 'Incident startDateTime must be within the on-call period' })
  })
})

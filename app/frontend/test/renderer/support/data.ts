import type { CalendarFeedPreview } from '../../../src/contract/calendar-feed'
import type { CompensationRate, CompensationRateList } from '../../../src/contract/compensation-rate'
import type { Earnings } from '../../../src/contract/earnings'
import type {
  Incident,
  IncidentEdit,
  IncidentList,
  IncidentLogInput
} from '../../../src/contract/incident'
import type { Holiday, OnCallPeriod, OnCallPeriodList } from '../../../src/contract/on-call-period'
import type { OvertimeEntries } from '../../../src/contract/overtime'
import type { OnCallPeriodReport } from '../../../src/contract/report'
import { SEEDED_PROFILE } from '../../fixtures/profile'

export { SEEDED_PROFILE }

export const PROFILE = SEEDED_PROFILE

export const HOLIDAYS: Holiday[] = [
  { date: '2026-01-06', name: 'Epiphany' },
  { date: '2026-01-07', name: 'Company day' }
]

export const PERIOD: OnCallPeriod = {
  id: 1,
  startDateTime: '2026-01-05T14:00:00',
  endDateTime: '2026-01-12T14:00:00',
  holidays: HOLIDAYS,
  imported: false,
  createdAt: '2026-01-01T10:00:00'
}

export const PERIOD_PAGE: OnCallPeriodList = {
  content: [PERIOD],
  page: 0,
  size: 20,
  totalElements: 1,
  totalPages: 1
}

/** The business wall clock the renderer screens label periods against. */
export const NOW = { now: '2026-01-07T09:00' }

/** Ended before `NOW`: the period from 29 December to 5 January. */
export const PAST_PERIOD: OnCallPeriod = {
  id: 2,
  startDateTime: '2025-12-29T14:00:00',
  endDateTime: '2026-01-05T14:00:00',
  holidays: [{ date: '2026-01-01', name: 'New Year’s Day' }],
  imported: false,
  createdAt: '2025-12-20T10:00:00'
}

/** Starts after `NOW`: the next handover, on 12 January. */
export const SCHEDULED_PERIOD: OnCallPeriod = {
  id: 3,
  startDateTime: '2026-01-12T14:00:00',
  endDateTime: '2026-01-19T14:00:00',
  holidays: [],
  imported: false,
  createdAt: '2026-01-02T10:00:00'
}

/** Newest first, as the list operation orders it, with one period in each status at `NOW`. */
export const HISTORY_PAGE: OnCallPeriodList = {
  content: [SCHEDULED_PERIOD, PERIOD, PAST_PERIOD],
  page: 0,
  size: 20,
  totalElements: 3,
  totalPages: 1
}

export const INCIDENT: Incident = {
  id: 7,
  onCallPeriodId: PERIOD.id,
  name: 'Disk full',
  startDateTime: '2026-01-07T02:00:00',
  endDateTime: '2026-01-07T04:00:00',
  createdAt: '2026-01-07T04:05:00'
}

export const INCIDENT_PAGE: IncidentList = {
  content: [INCIDENT],
  page: 0,
  size: 20,
  totalElements: 1,
  totalPages: 1
}

export const INCIDENT_LOG: IncidentLogInput = {
  onCallPeriodId: PERIOD.id,
  name: 'Disk full',
  startDateTime: '2026-01-07T02:00',
  endDateTime: '2026-01-07T04:00'
}

export const INCIDENT_EDIT: IncidentEdit = {
  id: INCIDENT.id,
  name: 'Disk almost full',
  startDateTime: '2026-01-07T02:00',
  endDateTime: '2026-01-07T04:00'
}

/**
 * The overtime the calculation claims for {@link INCIDENT}: one base line and one allowance line,
 * both at the scale the operation writes (`'2.0000'`).
 */
export const INCIDENT_OVERTIME: OvertimeEntries = {
  incidentId: INCIDENT.id,
  hoursSummary: '2h overtime + 2h 50% allowance',
  entries: [
    {
      incidentId: INCIDENT.id,
      overtimeHours: '2.0000',
      allowanceHours: null,
      allowancePercentage: null,
      date: '2026-01-07',
      timeFrom: '02:00:00',
      timeTo: '04:00:00',
      isAllowanceEntry: false
    },
    {
      incidentId: INCIDENT.id,
      overtimeHours: null,
      allowanceHours: '2.0000',
      allowancePercentage: '50.0000',
      date: '2026-01-07',
      timeFrom: '02:00:00',
      timeTo: '04:00:00',
      isAllowanceEntry: true
    }
  ]
}

export const RATES: CompensationRate[] = [
  {
    id: 11,
    rateCategory: 'OVERTIME_ALLOWANCE',
    overtimeDayType: 'WEEKDAY',
    label: 'Weekday 50%',
    timeFrom: '18:00',
    timeTo: '20:00',
    percentage: '50.0000'
  },
  {
    id: 12,
    rateCategory: 'OVERTIME_ALLOWANCE',
    overtimeDayType: 'SATURDAY',
    label: 'Saturday 50%',
    timeFrom: '18:00',
    timeTo: '20:00',
    percentage: '50.0000'
  },
  {
    id: 13,
    rateCategory: 'OVERTIME_ALLOWANCE',
    overtimeDayType: 'SUNDAY_HOLIDAY',
    label: 'Sunday 50%',
    timeFrom: '18:00',
    timeTo: '20:00',
    percentage: '50.0000'
  },
  {
    id: 14,
    rateCategory: 'OVERTIME_ALLOWANCE',
    overtimeDayType: 'WEEKDAY',
    label: 'Weekday 35%',
    timeFrom: '20:00',
    timeTo: '22:00',
    percentage: '35.0000'
  },
  {
    id: 16,
    rateCategory: 'OVERTIME_ALLOWANCE',
    overtimeDayType: 'SATURDAY',
    label: 'Saturday 35%',
    timeFrom: '20:00',
    timeTo: '22:00',
    percentage: '35.0000'
  },
  {
    id: 17,
    rateCategory: 'OVERTIME_ALLOWANCE',
    overtimeDayType: 'SUNDAY_HOLIDAY',
    label: 'Sunday 35%',
    timeFrom: '20:00',
    timeTo: '22:00',
    percentage: '35.0000'
  },
  {
    id: 1,
    rateCategory: 'OVERTIME_BASE',
    overtimeDayType: null,
    label: 'Overtime base',
    timeFrom: null,
    timeTo: null,
    percentage: '100.0000'
  },
  {
    id: 2,
    rateCategory: 'ONCALL_WEEKDAY_SATURDAY',
    overtimeDayType: null,
    label: 'On-call weekday',
    timeFrom: null,
    timeTo: null,
    percentage: '0.06700'
  },
  {
    id: 15,
    rateCategory: 'OVERTIME_ALLOWANCE',
    overtimeDayType: null,
    label: 'Incomplete slot',
    timeFrom: '22:00',
    timeTo: '23:00',
    percentage: '10.0000'
  }
]

export const RATE_PAGE: CompensationRateList = {
  content: RATES,
  page: 0,
  size: 100,
  totalElements: RATES.length,
  totalPages: 1
}

/**
 * The money view of {@link PERIOD}: three standby days in both rate types — the third capped at the
 * 15-hour ceiling — and one incident. The amounts are the scale-2 text the operation answers, and
 * they add up: 15.68 + 24.00 + 33.60 + 20.00 is the grand total.
 */
export const EARNINGS: Earnings = {
  periodId: PERIOD.id,
  periodStart: PERIOD.startDateTime,
  periodEnd: PERIOD.endDateTime,
  standbyLines: [
    {
      date: '2026-01-05',
      dayLabel: 'Monday',
      compensationLabel: 'On-call Monday–Saturday',
      hours: '7.0000',
      amount: '15.68',
      capped: false
    },
    {
      date: '2026-01-06',
      dayLabel: 'Holiday',
      compensationLabel: 'On-call Sunday / Holiday',
      hours: '24.0000',
      amount: '24.00',
      capped: false
    },
    {
      date: '2026-01-07',
      dayLabel: 'Wednesday',
      compensationLabel: 'On-call Monday–Saturday',
      hours: '15.0000',
      amount: '33.60',
      capped: true
    }
  ],
  incidentLines: [
    {
      incidentId: INCIDENT.id,
      incidentName: INCIDENT.name,
      hoursSummary: '2h overtime + 2h 50% allowance',
      subtotal: '20.00'
    }
  ],
  grandTotal: '93.28'
}

/**
 * The MyHR report of {@link PERIOD}: the same three standby days as {@link EARNINGS} in both rate
 * types — the third capped — the holidays the calculation priced, and the incident's overtime as one
 * base line and the allowance line that prices it.
 */
export const REPORT: OnCallPeriodReport = {
  periodId: PERIOD.id,
  periodStart: PERIOD.startDateTime,
  periodEnd: PERIOD.endDateTime,
  incidentCount: 1,
  incidentIds: [INCIDENT.id],
  holidays: HOLIDAYS,
  standbyLines: [
    {
      date: '2026-01-05',
      dayLabel: 'Monday',
      hours: '7.0000',
      rateType: 'WEEKDAY_SATURDAY',
      capped: false
    },
    {
      date: '2026-01-06',
      dayLabel: 'Holiday',
      hours: '24.0000',
      rateType: 'SUNDAY_HOLIDAY',
      capped: false
    },
    {
      date: '2026-01-07',
      dayLabel: 'Wednesday',
      hours: '15.0000',
      rateType: 'WEEKDAY_SATURDAY',
      capped: true
    }
  ],
  overtimeLines: [
    {
      date: '2026-01-07',
      isAllowanceEntry: false,
      allowancePercentage: null,
      hours: '2.0000',
      incidentIds: [INCIDENT.id]
    },
    {
      date: '2026-01-07',
      isAllowanceEntry: true,
      allowancePercentage: '50.0000',
      hours: '2.0000',
      incidentIds: [INCIDENT.id]
    }
  ]
}

export const CALENDAR_FEED: CalendarFeedPreview = {
  upcoming: [
    {
      startDateTime: '2026-02-02T14:00:00',
      endDateTime: '2026-02-09T14:00:00',
      summary: 'Primary on-call'
    }
  ],
  past: []
}

/**
 * A transcription of the walk's fixture in `docs/design/report.md` § The order, at the scales the
 * contract carries (`'7.0000'`, `'35.0000'`) rather than the JSON numbers the golden file records.
 * The golden suite owns the fixture itself; this is the shape the walk reads.
 */
export const FULL_WEEK_REPORT: OnCallPeriodReport = {
  periodId: 1,
  periodStart: '2025-12-01T14:00:00',
  periodEnd: '2025-12-08T14:00:00',
  incidentCount: 3,
  incidentIds: [1, 2, 3],
  holidays: [{ date: '2025-12-04', name: 'Company day' }],
  standbyLines: [
    {
      date: '2025-12-01',
      dayLabel: 'Monday',
      hours: '7.0000',
      rateType: 'WEEKDAY_SATURDAY',
      capped: false
    },
    {
      date: '2025-12-02',
      dayLabel: 'Tuesday',
      hours: '15.0000',
      rateType: 'WEEKDAY_SATURDAY',
      capped: true
    },
    {
      date: '2025-12-03',
      dayLabel: 'Wednesday',
      hours: '15.0000',
      rateType: 'WEEKDAY_SATURDAY',
      capped: true
    },
    {
      date: '2025-12-04',
      dayLabel: 'Holiday',
      hours: '24.0000',
      rateType: 'SUNDAY_HOLIDAY',
      capped: false
    },
    {
      date: '2025-12-05',
      dayLabel: 'Friday',
      hours: '15.0000',
      rateType: 'WEEKDAY_SATURDAY',
      capped: true
    },
    {
      date: '2025-12-06',
      dayLabel: 'Saturday',
      hours: '24.0000',
      rateType: 'WEEKDAY_SATURDAY',
      capped: false
    },
    {
      date: '2025-12-07',
      dayLabel: 'Sunday',
      hours: '24.0000',
      rateType: 'SUNDAY_HOLIDAY',
      capped: false
    },
    {
      date: '2025-12-08',
      dayLabel: 'Monday',
      hours: '9.0000',
      rateType: 'WEEKDAY_SATURDAY',
      capped: false
    }
  ],
  overtimeLines: [
    {
      date: '2025-12-01',
      isAllowanceEntry: false,
      allowancePercentage: null,
      hours: '3.0000',
      incidentIds: [1]
    },
    {
      date: '2025-12-01',
      isAllowanceEntry: true,
      allowancePercentage: '35.0000',
      hours: '3.0000',
      incidentIds: [1]
    },
    {
      date: '2025-12-04',
      isAllowanceEntry: false,
      allowancePercentage: null,
      hours: '1.0000',
      incidentIds: [2]
    },
    {
      date: '2025-12-04',
      isAllowanceEntry: true,
      allowancePercentage: '100.0000',
      hours: '1.0000',
      incidentIds: [2]
    },
    {
      date: '2025-12-05',
      isAllowanceEntry: false,
      allowancePercentage: null,
      hours: '1.0000',
      incidentIds: [3]
    },
    {
      date: '2025-12-05',
      isAllowanceEntry: true,
      allowancePercentage: '50.0000',
      hours: '1.0000',
      incidentIds: [3]
    },
    {
      date: '2025-12-06',
      isAllowanceEntry: false,
      allowancePercentage: null,
      hours: '1.0000',
      incidentIds: [3]
    },
    {
      date: '2025-12-06',
      isAllowanceEntry: true,
      allowancePercentage: '50.0000',
      hours: '1.0000',
      incidentIds: [3]
    }
  ]
}

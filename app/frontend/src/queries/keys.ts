/**
 * Every query key in one tree-shaped object, so invalidation can target a whole branch (a
 * resource's `root()`) or one query (its leaf). The keys identify cached data rather than the
 * transport that produced it, which is why the shape outlives any one client.
 */
export const QUERY_KEYS = {
  clock: {
    root: () => ['clock'] as const
  },
  /** Whether the first-run wizard is due (#504): the store's answer, re-read after a reset. */
  setup: {
    root: () => ['setup'] as const
  },
  /** The appearance preference (#612): the control reads one value and writes it back. */
  theme: {
    root: () => ['theme'] as const
  },
  /** This build's version and the staged one, for Settings → Data (#612). */
  update: {
    root: () => ['update'] as const,
    status: () => [...QUERY_KEYS.update.root(), 'status'] as const
  },
  calendarFeed: {
    root: () => ['calendarFeed'] as const,
    preview: () => [...QUERY_KEYS.calendarFeed.root(), 'preview'] as const
  },
  earnings: {
    root: () => ['earnings'] as const,
    byPeriod: (periodId: number) => [...QUERY_KEYS.earnings.root(), periodId] as const
  },
  onCallPeriodReport: {
    root: () => ['onCallPeriodReport'] as const,
    byPeriod: (periodId: number) => [...QUERY_KEYS.onCallPeriodReport.root(), periodId] as const
  },
  onCallPeriods: {
    root: () => ['onCallPeriods'] as const,
    list: () => [...QUERY_KEYS.onCallPeriods.root(), 'list'] as const,
    byId: (periodId: number) => [...QUERY_KEYS.onCallPeriods.root(), 'byId', periodId] as const
  },
  profile: {
    root: () => ['profile'] as const
  },
  compensationRates: {
    root: () => ['compensationRates'] as const
  },
  holidays: {
    root: () => ['holidays'] as const,
    byPeriod: (periodId: number) => [...QUERY_KEYS.holidays.root(), periodId] as const
  },
  incidents: {
    root: () => ['incidents'] as const,
    byPeriod: (onCallPeriodId: number) =>
      [...QUERY_KEYS.incidents.root(), 'byPeriod', onCallPeriodId] as const,
    /** One incident's calculated overtime, the summary the period detail prints under its row. */
    overtime: (incidentId: number) =>
      [...QUERY_KEYS.incidents.root(), 'overtime', incidentId] as const
  }
} as const

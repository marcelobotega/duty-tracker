import type { EngineerProfile } from '../../src/contract/profile'

/**
 * The seeded engineer profile, hand-copied from `002-seed.sql` rather than read back through the
 * code it tests. One copy, shared by the main and renderer suites: a seed change that leaves any of
 * them behind should fail every one of them.
 *
 * The days are the calendar order `profile:get` answers in, not the alphabetical order the column
 * stores ('FRIDAY,MONDAY,…'): the app response sorted by `DayOfWeek.getValue()`, so a app that
 * echoed the column would be visibly different in the window.
 */
export const SEEDED_PROFILE: EngineerProfile = {
  id: 1,
  workingDays: ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY'],
  workStartTime: '09:00:00',
  workEndTime: '17:00:00',
  hourlyRate: '1.00',
  standbyWeekdaySaturdayPercentage: '0.06700',
  standbyWeekdaySundayHolidayPercentage: '0.08400',
  calendarFeedUrl: null
}

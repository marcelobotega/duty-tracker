/**
 * The adapter-owned renderer operation names, one per entry in the generated-bindings table.
 * Keeping the list separate from the generated binding imports lets renderer tests stub the bridge
 * without loading the Wails runtime; `operations.ts` is type-checked against these names.
 */
export const wailsOperationNames = [
  'profile:create',
  'profile:get',
  'profile:update',
  'profile:delete',
  'calendarFeed:preview',
  'calendarFeed:sync',
  'calendarFeed:lastRun',
  'clock:now',
  'setup:status',
  'setup:complete',
  'setup:reset',
  'theme:get',
  'theme:set',
  'updates:status',
  'updates:check',
  'updates:apply',
  'updates:setAutomatic',
  'external:open',
  'clipboard:writeText',
  'sidebar:set',
  'compensationRates:list',
  'compensationRates:create',
  'compensationRates:update',
  'compensationRates:delete',
  'onCallPeriods:list',
  'onCallPeriods:get',
  'onCallPeriods:create',
  'onCallPeriods:update',
  'onCallPeriods:delete',
  'onCallPeriods:getHolidays',
  'onCallPeriods:replaceHolidays',
  'onCallPeriods:calculate',
  'onCallPeriods:getEarnings',
  'onCallPeriods:getReport',
  'incidents:log',
  'incidents:list',
  'incidents:get',
  'incidents:calculate',
  'incidents:update',
  'incidents:delete'
] as const

export type WailsOperationName = (typeof wailsOperationNames)[number]

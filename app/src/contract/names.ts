/**
 * The channel list as data — the one runtime list of operations. The preload builds its bridge
 * from this array and must not import the schemas (and with them zod), so the list is written
 * out here. `operations.ts` is typed against `OperationName` below, so the compiler rejects an
 * operation the schemas do not answer and (by excess-property check) one the list does not name;
 * the contract test re-checks the same agreement at runtime.
 */
export const operationNames = [
  'profile:create',
  'profile:get',
  'profile:update',
  'profile:delete',
  'clock:now',
  'setup:status',
  'setup:complete',
  'setup:reset',
  'theme:get',
  'theme:set',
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
  'incidents:delete',
  'compensationRates:list',
  'compensationRates:create',
  'compensationRates:update',
  'compensationRates:delete',
  'calendarFeed:preview',
  // The window's clipboard: main owns the write because the renderer denies every Chromium
  // permission check, and a copied report is the MyHR extension's paste.
  'clipboard:writeText',
  // Settings → Data (#612): the version line, the check it asks for, and the swap the staged build
  // offers. The menu, the tray and the launch timer keep checking in main.
  'update:status',
  'update:check',
  // The self-updater's one write (#507): the window asks main to swap the staged bundle and
  // relaunch. Dismissing the notice and the automatic-updates switch are main's facts too, so
  // every window agrees on them.
  'update:restart',
  'update:dismiss',
  'update:setEnabled',
  'sidebar:set'
] as const

export type OperationName = (typeof operationNames)[number]

/**
 * The one channel that travels the other way (#506): main sends the window a command. It lives here,
 * beside the operation names, because the preload must not load zod — the command schema does, and
 * a preload that imported `contract/commands.ts` would ship a validator into the sandbox.
 */
export const APP_COMMAND_CHANNEL = 'app:command'

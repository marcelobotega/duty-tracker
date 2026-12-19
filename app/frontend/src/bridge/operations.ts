import {
  CalendarFeedService,
  ClockService,
  CompensationRateService,
  HolidayService,
  IncidentService,
  OnCallPeriodCalculationService,
  OnCallPeriodService,
  ProfileService,
  SetupService,
  SidebarService,
  ThemeService,
  UpdatesService
} from '../../bindings/github.com/marcelorodrigo/duty-tracker/app/internal/ipc/index.js'
import {
  ClipboardService,
  ExternalService
} from '../../bindings/github.com/marcelorodrigo/duty-tracker/app/internal/desktop/index.js'
import type { WailsOperationName } from './operationNames'
import type {
  CalendarFeedPreview,
  CalendarFeedLastRun,
  CalendarFeedSyncResult,
  ClipboardWriteTextRequest,
  ClockNowResponse,
  CompensationRateDeleteRequest,
  CompensationRateEdit,
  CompensationRateInput,
  CompensationRateList,
  CompensationRateResponse,
  Earnings,
  EngineerProfileInput,
  EngineerProfileResponse,
  ExternalOpenRequest,
  Holiday,
  HolidayPeriodRequest,
  HolidaySetRequest,
  IncidentList,
  IncidentListQuery,
  IncidentLogRequest,
  IncidentRequest,
  IncidentResponse,
  IncidentUpdate,
  NewOnCallPeriod,
  OnCallDayEntries,
  OnCallPeriodList,
  OnCallPeriodReport,
  OnCallPeriodRequest,
  OnCallPeriodResponse,
  OnCallPeriodUpdate,
  OvertimeEntries,
  PageQuery,
  SetupStatus,
  SidebarSetRequest,
  ThemeSettings,
  UpdateSettings,
  UpdateStatus
} from '../../bindings/github.com/marcelorodrigo/duty-tracker/app/internal/contract/index.js'

/**
 * The operations the Go services currently answer, mapped to their generated Wails binding
 * functions. One entry per operation: the compiler rejects an operation added to the signature
 * table without a mapping, a mapping to a renamed/changed generated method, and an extra key.
 */
type GeneratedOperationSignatures = {
  readonly 'profile:create': (input: EngineerProfileInput) => Promise<EngineerProfileResponse>
  readonly 'profile:get': () => Promise<EngineerProfileResponse>
  readonly 'profile:update': (input: EngineerProfileInput) => Promise<EngineerProfileResponse>
  readonly 'profile:delete': () => Promise<void>
  readonly 'calendarFeed:preview': () => Promise<CalendarFeedPreview>
  readonly 'calendarFeed:sync': () => Promise<CalendarFeedSyncResult>
  readonly 'calendarFeed:lastRun': () => Promise<CalendarFeedLastRun>
  readonly 'clock:now': () => Promise<ClockNowResponse>
  readonly 'setup:status': () => Promise<SetupStatus>
  readonly 'setup:complete': () => Promise<SetupStatus>
  readonly 'setup:reset': () => Promise<SetupStatus>
  readonly 'theme:get': () => Promise<ThemeSettings>
  readonly 'theme:set': (input: ThemeSettings) => Promise<ThemeSettings>
  readonly 'updates:status': () => Promise<UpdateStatus>
  readonly 'updates:check': () => Promise<void>
  readonly 'updates:apply': () => Promise<void>
  readonly 'updates:setAutomatic': (input: UpdateSettings) => Promise<UpdateSettings>
  readonly 'external:open': (input: ExternalOpenRequest) => Promise<void>
  readonly 'clipboard:writeText': (input: ClipboardWriteTextRequest) => Promise<void>
  readonly 'sidebar:set': (input: SidebarSetRequest) => Promise<void>
  readonly 'compensationRates:list': (input: PageQuery) => Promise<CompensationRateList>
  readonly 'compensationRates:create': (
    input: CompensationRateInput
  ) => Promise<CompensationRateResponse>
  readonly 'compensationRates:update': (
    input: CompensationRateEdit
  ) => Promise<CompensationRateResponse>
  readonly 'compensationRates:delete': (input: CompensationRateDeleteRequest) => Promise<void>
  readonly 'onCallPeriods:list': (input: PageQuery) => Promise<OnCallPeriodList>
  readonly 'onCallPeriods:get': (input: OnCallPeriodRequest) => Promise<OnCallPeriodResponse>
  readonly 'onCallPeriods:create': (input: NewOnCallPeriod) => Promise<OnCallPeriodResponse>
  readonly 'onCallPeriods:update': (input: OnCallPeriodUpdate) => Promise<OnCallPeriodResponse>
  readonly 'onCallPeriods:delete': (input: OnCallPeriodRequest) => Promise<void>
  readonly 'onCallPeriods:getHolidays': (input: HolidayPeriodRequest) => Promise<Holiday[] | null>
  readonly 'onCallPeriods:replaceHolidays': (input: HolidaySetRequest) => Promise<Holiday[] | null>
  readonly 'onCallPeriods:calculate': (input: OnCallPeriodRequest) => Promise<OnCallDayEntries>
  readonly 'onCallPeriods:getEarnings': (input: OnCallPeriodRequest) => Promise<Earnings>
  readonly 'onCallPeriods:getReport': (input: OnCallPeriodRequest) => Promise<OnCallPeriodReport>
  readonly 'incidents:log': (input: IncidentLogRequest) => Promise<IncidentResponse>
  readonly 'incidents:list': (input: IncidentListQuery) => Promise<IncidentList>
  readonly 'incidents:get': (input: IncidentRequest) => Promise<IncidentResponse>
  readonly 'incidents:calculate': (input: IncidentRequest) => Promise<OvertimeEntries>
  readonly 'incidents:update': (input: IncidentUpdate) => Promise<IncidentResponse>
  readonly 'incidents:delete': (input: IncidentRequest) => Promise<void>
}

type OperationTable = {
  readonly [Name in WailsOperationName]: GeneratedOperationSignatures[Name]
}

export type { WailsOperationName } from './operationNames'

export const wailsOperations = {
  'profile:create': ProfileService.Create,
  'profile:get': ProfileService.Get,
  'profile:update': ProfileService.Update,
  'profile:delete': ProfileService.Delete,
  'calendarFeed:preview': CalendarFeedService.Preview,
  'calendarFeed:sync': CalendarFeedService.Sync,
  'calendarFeed:lastRun': CalendarFeedService.LastRun,
  'clock:now': ClockService.Now,
  'setup:status': SetupService.Status,
  'setup:complete': SetupService.Complete,
  'setup:reset': SetupService.Reset,
  'theme:get': ThemeService.Get,
  'theme:set': ThemeService.Set,
  'updates:status': UpdatesService.Status,
  'updates:check': UpdatesService.Check,
  'updates:apply': UpdatesService.Apply,
  'updates:setAutomatic': UpdatesService.SetAutomatic,
  'sidebar:set': SidebarService.Set,
  'external:open': ExternalService.Open,
  'clipboard:writeText': ClipboardService.WriteText,
  'compensationRates:list': CompensationRateService.List,
  'compensationRates:create': CompensationRateService.Create,
  'compensationRates:update': CompensationRateService.Update,
  'compensationRates:delete': CompensationRateService.Delete,
  'onCallPeriods:list': OnCallPeriodService.List,
  'onCallPeriods:get': OnCallPeriodService.Get,
  'onCallPeriods:create': OnCallPeriodService.Create,
  'onCallPeriods:update': OnCallPeriodService.Update,
  'onCallPeriods:delete': OnCallPeriodService.Delete,
  'onCallPeriods:getHolidays': HolidayService.GetHolidays,
  'onCallPeriods:replaceHolidays': HolidayService.ReplaceHolidays,
  'onCallPeriods:calculate': OnCallPeriodCalculationService.Calculate,
  'onCallPeriods:getEarnings': OnCallPeriodCalculationService.GetEarnings,
  'onCallPeriods:getReport': OnCallPeriodCalculationService.GetReport,
  'incidents:log': IncidentService.Log,
  'incidents:list': IncidentService.List,
  'incidents:get': IncidentService.Get,
  'incidents:calculate': IncidentService.Calculate,
  'incidents:update': IncidentService.Update,
  'incidents:delete': IncidentService.Delete
} satisfies OperationTable

export type WailsOperationInput<Name extends WailsOperationName> =
  Parameters<GeneratedOperationSignatures[Name]> extends [infer Input, ...unknown[]]
    ? Input
    : void

export type WailsOperationOutput<Name extends WailsOperationName> = Awaited<
  ReturnType<GeneratedOperationSignatures[Name]>
>

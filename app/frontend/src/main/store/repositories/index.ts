import type { Database } from '../database'
import { createStateRepository, type StateRepository } from '../state'
import {
  createCompensationRateRepository,
  type CompensationRateRepository
} from './compensation-rate'
import { createEngineerProfileRepository, type EngineerProfileRepository } from './engineer-profile'
import { createHolidayRepository, type HolidayRepository } from './holiday'
import { createIncidentRepository, type IncidentRepository } from './incident'
import { createOnCallPeriodRepository, type OnCallPeriodRepository } from './on-call-period'
import { createSettingsRepository, type SettingsRepository } from './settings'
import { createSetupRepository, type SetupRepository } from './setup'

export interface Repositories {
  readonly profile: EngineerProfileRepository
  readonly rates: CompensationRateRepository
  readonly periods: OnCallPeriodRepository
  readonly holidays: HolidayRepository
  readonly incidents: IncidentRepository
  /** The whole state as one value, for the first-run check and the reset (#504). */
  readonly state: StateRepository
  /** What the app recorded about its own first run (#504). */
  readonly setup: SetupRepository
  readonly settings: SettingsRepository
}

export function createRepositories(database: Database): Repositories {
  return {
    profile: createEngineerProfileRepository(database),
    rates: createCompensationRateRepository(database),
    periods: createOnCallPeriodRepository(database),
    holidays: createHolidayRepository(database),
    incidents: createIncidentRepository(database),
    state: createStateRepository(database),
    setup: createSetupRepository(database),
    settings: createSettingsRepository(database)
  }
}

export type { CompensationRateRepository } from './compensation-rate'
export type { EngineerProfileRepository } from './engineer-profile'
export type { HolidayRepository } from './holiday'
export type { IncidentRepository } from './incident'
export type { OnCallPeriodRepository } from './on-call-period'
export type { StateRepository, StoreState } from '../state'
export type { SettingsRepository } from './settings'
export type { SetupRecord, SetupRepository } from './setup'

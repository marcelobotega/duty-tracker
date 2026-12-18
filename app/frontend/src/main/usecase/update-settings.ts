import type { UpdateStatus } from '../updater/service'

/**
 * Settings → Data's automatic-updates switch, as a use case (#612): the handler interface depends
 * on the settings write and the updater service by shape, the way the theme handlers depend on
 * theirs, so the suite at this seam can hold either side as a stub.
 *
 * The order is the behaviour: the choice persists first, then the running service follows, so a
 * launch that races the write still reads the durable answer. Turning updates back on asks for a
 * quiet check right away; turning them off asks for nothing.
 */
export interface AutoUpdateSettings {
  writeAutoUpdate(enabled: boolean): void
}

export interface AutomaticUpdates {
  setEnabled(enabled: boolean): void
  check(options?: { interactive?: boolean }): Promise<unknown>
  status(): UpdateStatus
}

export function createUpdateSettingsHandlers(settings: AutoUpdateSettings, updates: AutomaticUpdates) {
  return {
    'update:setEnabled': ({ enabled }: { enabled: boolean }): UpdateStatus => {
      settings.writeAutoUpdate(enabled)
      updates.setEnabled(enabled)

      if (enabled) {
        void updates.check({ interactive: false })
      }

      return updates.status()
    }
  }
}

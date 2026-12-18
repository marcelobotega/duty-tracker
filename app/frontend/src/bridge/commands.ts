import { Events } from '@wailsio/runtime'
import { AppCommand } from '../../bindings/events/index.js'
import type { AppCommandPayload } from '../../bindings/github.com/marcelorodrigo/duty-tracker/app/internal/contract/index.js'

export type CommandListener = (command: AppCommandPayload) => void

/**
 * Subscribes to Go's typed `app:command` event at module load. The generated event constant and
 * `CustomEvents` augmentation make the event name and payload type compile-checked; the returned
 * function unsubscribes.
 */
export function subscribeCommands(listener: CommandListener): () => void {
  return Events.On(AppCommand, (event) => {
    listener(event.data)
  })
}

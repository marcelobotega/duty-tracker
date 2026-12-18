import type { AppCommand } from './commands'
import type { OperationInput, OperationName, OperationOutput } from './operations'
import type { Result } from './result'

/**
 * Splits an operation name the way the preload nests it: the namespace before the colon, the method
 * after it, so `profile:get` is `profile.get`.
 */
type Namespace<Name extends OperationName> = Name extends `${infer Head}:${string}` ? Head : never

type Method<Name extends OperationName> = Name extends `${string}:${infer Tail}` ? Tail : never

/**
 * What the preload puts on `window.api`: one method per declared operation, plus one subscription
 * for the commands the main process sends back (#506). There is deliberately no
 * `invoke(channel, payload)` here — a bridge that can reach any channel Electron happens to have
 * registered is `nodeIntegration` with extra steps — and the subscription listens on the one
 * declared command channel only.
 */
export type DutyTrackerBridge = {
  readonly [Key in OperationName as Namespace<Key>]: {
    readonly [Name in OperationName as Namespace<Name> extends Namespace<Key>
      ? Method<Name>
      : never]: (input: OperationInput<Name>) => Promise<Result<OperationOutput<Name>>>
  }
} & {
  readonly commands: {
    /** Subscribes to main's commands; the returned function unsubscribes. */
    readonly on: (listener: (command: AppCommand) => void) => () => void
  }
}

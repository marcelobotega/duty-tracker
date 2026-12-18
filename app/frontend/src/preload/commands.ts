import type { AppCommand } from '~/contract/commands'
import { APP_COMMAND_CHANNEL } from '~/contract/names'
import type { Subscribe } from './bridge'

/**
 * The smallest thing this module needs from Electron's IPC, injected so the subscription is
 * testable without a renderer process.
 */
export interface CommandTransport {
  on(channel: string, listener: (payload: unknown) => void): () => void
}

/**
 * Listens on the declared command channel and hands the payload to the window (#506). The payload
 * is not parsed here: Zod is deliberately not part of the preload bundle, and the renderer parses
 * with `appCommandSchema` before acting on it — the sender is the main process for this window, so a
 * malformed command is a build bug rather than an input to defend against.
 */
export function createCommandSubscription(transport: CommandTransport): Subscribe {
  return (listener: (command: AppCommand) => void) =>
    transport.on(APP_COMMAND_CHANNEL, (payload) => listener(payload as AppCommand))
}

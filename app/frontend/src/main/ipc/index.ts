import type { ZodError } from 'zod'
import { operationNames } from '~/contract/names'
import {
  operations,
  type OperationInput,
  type OperationName,
  type OperationOutput,
  type OperationSchemas
} from '~/contract/operations'
import {
  AppError,
  failure,
  success,
  type Failure,
  type FieldIssue,
  type Result
} from '~/contract/result'

/**
 * What this layer needs from Electron: registering one channel. `platform/ipc.ts` is the only
 * implementation, which keeps Electron out of here and makes the registry testable without a
 * process.
 */
export interface IpcRegistrar {
  handle(channel: OperationName, listener: (payload: unknown) => Promise<Result<unknown>>): void
}

export type OperationHandler<Name extends OperationName> = (
  input: OperationInput<Name>
) => OperationOutput<Name> | Promise<OperationOutput<Name>>

/** One handler per declared operation: the compiler rejects a handler wired to the wrong channel. */
export type OperationHandlers = {
  readonly [Name in OperationName]: OperationHandler<Name>
}

const UNEXPECTED = 'The operation failed unexpectedly.'

/**
 * Registers every declared operation, and nothing else. A channel that is not in the contract has
 * no listener, and the renderer's bridge has no method that could name one.
 */
export function registerOperations(registrar: IpcRegistrar, handlers: OperationHandlers): void {
  for (const name of operationNames) {
    registerOperation(registrar, name, operations[name], handlers[name])
  }
}

/**
 * One channel: parse the payload, run the use case, parse the result. Both parses happen here so a
 * renderer never receives (or sends) a value the operation did not promise.
 */
function registerOperation<Name extends OperationName>(
  registrar: IpcRegistrar,
  name: Name,
  schemas: OperationSchemas<Name>,
  handler: OperationHandler<Name>
): void {
  registrar.handle(name, async (payload) => {
    // Everything is guarded, not just the handler: a schema that throws — a getter on the data, a
    // bug in a refinement — has to answer with an envelope too, or a raw rejection crosses the
    // boundary the envelope exists to keep shut.
    try {
      const input = schemas.input.safeParse(payload)

      if (!input.success) {
        return failure(
          'VALIDATION_FAILED',
          'The request did not pass validation.',
          fieldIssues(input.error)
        )
      }

      const output = schemas.output.safeParse(await handler(input.data))

      if (!output.success) {
        // A bug in this app: the renderer gets the code and the detail stays in the main process's
        // log, where the stack trace is useful and page code cannot read it.
        console.error(
          `[ipc] ${name} returned a result that does not match its contract`,
          output.error
        )

        return failure('INTERNAL', UNEXPECTED)
      }

      return success(output.data)
    } catch (error) {
      return toFailure(error)
    }
  })
}

/** A thrown error never crosses the boundary, and one the app did not intend becomes `INTERNAL`. */
function toFailure(error: unknown): Failure {
  if (error instanceof AppError) {
    return failure(error.code, error.message, error.details)
  }

  console.error('[ipc] an operation failed unexpectedly', error)

  return failure('INTERNAL', UNEXPECTED)
}

function fieldIssues(error: ZodError): FieldIssue[] {
  return error.issues.map((issue) => ({
    field: issue.path.map(String).join('.'),
    message: issue.message
  }))
}

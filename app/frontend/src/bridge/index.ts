import {
  ERROR_CODES,
  failure,
  success,
  type ErrorCode,
  type FieldIssue,
  type Result
} from '~/contract/result'
import { subscribeCommands, type CommandListener } from './commands'
import { subscribeUpdates, type UpdateListener } from './updates'
import {
  wailsOperations,
  type WailsOperationInput,
  type WailsOperationName,
  type WailsOperationOutput
} from './operations'

const UNEXPECTED = 'The operation failed unexpectedly.'
const KNOWN_CODES = new Set<string>(ERROR_CODES)

/** The wire failure Go's MarshalError serialises as the rejected call's cause. */
interface DecodedFailure {
  readonly code: ErrorCode
  readonly message: string
  readonly details?: readonly FieldIssue[]
}

type Namespace<Name extends string> = Name extends `${infer Head}:${string}` ? Head : never
type Method<Name extends string> = Name extends `${string}:${infer Tail}` ? Tail : never

/** The frozen window.api shape derived from the mapped operations plus commands.on. */
export type WailsBridge = {
  readonly [Name in WailsOperationName as Namespace<Name>]: {
    readonly [Key in WailsOperationName as Namespace<Key> extends Namespace<Name>
      ? Method<Key>
      : never]: (
      input: WailsOperationInput<Key>
    ) => Promise<Result<WailsOperationOutput<Key>>>
  }
} & {
  readonly commands: {
    readonly on: (listener: CommandListener) => () => void
  }
} & {
  readonly updates: {
    readonly on: (listener: UpdateListener) => () => void
  }
}

/**
 * Builds the renderer bridge over generated Wails bindings. Every operation answers the envelope
 * the renderer's call() already unwraps; there is no generic invoke and no validation preflight —
 * Go validates requests and serialises structured failures through MarshalError.
 */
export function createWailsBridge(): WailsBridge {
  const namespaces: Record<string, Record<string, (input: unknown) => Promise<Result<unknown>>>> =
    {}

  for (const name of Object.keys(wailsOperations) as WailsOperationName[]) {
    const separator = name.indexOf(':')
    const namespace = name.slice(0, separator)
    const method = name.slice(separator + 1)
    const group = (namespaces[namespace] ??= {})

    group[method] = (input) => invoke(name, input as WailsOperationInput<typeof name>)
  }

  return deepFreeze({
    ...namespaces,
    commands: { on: subscribeCommands },
    updates: { ...namespaces.updates, on: subscribeUpdates }
  }) as WailsBridge
}

/** Installs the frozen adapter as window.api; `main.ts` calls this before Vue mounts. */
export function installBridge(): WailsBridge {
  const bridge = createWailsBridge()

  Object.defineProperty(window, 'api', {
    value: bridge,
    configurable: false,
    writable: false
  })

  return bridge
}

async function invoke<Name extends WailsOperationName>(
  name: Name,
  input: WailsOperationInput<Name>
): Promise<Result<WailsOperationOutput<Name>>> {
  try {
    const call = wailsOperations[name] as unknown as (
      payload: WailsOperationInput<Name>
    ) => Promise<WailsOperationOutput<Name>>
    const data = await call(input)

    return success(data)
  } catch (error) {
    const decoded = decodeRejection(error)

    if (decoded !== undefined) {
      return failure(decoded.code, decoded.message, decoded.details)
    }

    console.error(`[bridge] ${name} failed unexpectedly`, error)

    return failure('INTERNAL' as ErrorCode, UNEXPECTED)
  }
}

/**
 * Decodes the rejected Wails call's cause: the structured `{code,message,details}` JSON object Go
 * serialised, or an array of them when Wails collected more than one error. Anything absent,
 * malformed or carrying an unknown code is unrecognised, so the caller logs it and answers
 * INTERNAL without leaking the raw error.
 */
function decodeRejection(error: unknown): DecodedFailure | undefined {
  if (typeof error !== 'object' || error === null || !('cause' in error)) {
    return undefined
  }

  const rawCause = (error as { cause?: unknown }).cause
  const candidate = Array.isArray(rawCause) ? rawCause[0] : rawCause

  if (typeof candidate !== 'object' || candidate === null || Array.isArray(candidate)) {
    return undefined
  }

  const record = candidate as Record<string, unknown>
  if (typeof record.code !== 'string' || !KNOWN_CODES.has(record.code)) {
    return undefined
  }
  if (typeof record.message !== 'string') {
    return undefined
  }

  const details = decodeDetails(record.details)
  if (details === false) {
    return undefined
  }

  return {
    code: record.code as ErrorCode,
    message: record.message,
    ...(details === undefined ? {} : { details })
  }
}

function decodeDetails(raw: unknown): readonly FieldIssue[] | undefined | false {
  if (raw === undefined) {
    return undefined
  }
  if (!Array.isArray(raw)) {
    return false
  }

  const details: FieldIssue[] = []
  for (const issue of raw) {
    if (typeof issue !== 'object' || issue === null || Array.isArray(issue)) {
      return false
    }
    const record = issue as Record<string, unknown>
    if (typeof record.field !== 'string' || typeof record.message !== 'string') {
      return false
    }
    details.push({ field: record.field, message: record.message })
  }

  return details
}

function deepFreeze<Value>(value: Value): Value {
  for (const child of Object.values(value as Record<string, unknown>)) {
    if (typeof child === 'object' && child !== null) {
      deepFreeze(child)
    }
  }

  return Object.freeze(value)
}


import { AppError } from '../../../src/contract/result'

/**
 * The failure one call raised, so a test reads its code and message instead of only asserting that
 * something threw. A call that answers is a test failure in its own right.
 */
export async function refusal(run: () => Promise<unknown>): Promise<AppError> {
  try {
    await run()
  } catch (error) {
    if (error instanceof AppError) {
      return error
    }

    throw error
  }

  throw new Error('the call answered, but it should have been refused')
}

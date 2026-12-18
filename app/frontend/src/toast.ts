import { createToaster as createQueue, type Toaster as ToastQueue } from '@ui-sdk/vue/toast'

/** The app has two toasts, not five: a write that failed, and a write whose result left the screen. */
export type ToastOptions =
  | { variant?: 'success' }
  | { variant: 'failure', description?: string }

/**
 * `toast(message, options)` works outside a component. `queue` is the region's half of the pair:
 * `ToastRegion` renders it, and `createToaster()` gives a suite its own queue so tests do not share
 * the window's.
 */
export type Toaster = ((message: string, options?: ToastOptions) => string) & {
  readonly queue: ToastQueue<string>
}

/** A success leaves on its own; the state vocabulary gives it four seconds and no action. */
export const SUCCESS_DURATION = 4000

/** One failure per surface: this id makes a second failure replace the first instead of stacking. */
const FAILURE_ID = 'failure'

export function createToaster(): Toaster {
  const queue = createQueue<string>()

  function toast(message: string, options: ToastOptions = {}): string {
    if (options.variant === 'failure') {
      return queue(message, {
        id: FAILURE_ID,
        description: options.description,
        type: 'error',
        duration: Infinity,
        cancel: { label: 'Dismiss' }
      })
    }

    return queue(message, {
      type: 'success',
      duration: SUCCESS_DURATION
    })
  }

  return Object.assign(toast, { queue })
}

/** The window's one surface. A test that needs a clean queue calls `createToaster()` instead. */
export const toast = createToaster()

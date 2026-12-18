import { createToaster as createQueue, type Toaster as ToastQueue } from '@ui-sdk/vue/toast'

/** A write's result, or a ready update. */
export type ToastOptions =
  | { variant?: 'success' }
  | { variant: 'failure', description?: string }
  | { variant: 'update', description?: string, apply: () => void }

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

const UPDATE_TOAST_ID = 'update-ready'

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

    if (options.variant === 'update') {
      return queue(message, {
        id: UPDATE_TOAST_ID,
        description: options.description,
        type: 'info',
        duration: Infinity,
        action: { label: 'Restart & Apply', onAction: () => options.apply() },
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

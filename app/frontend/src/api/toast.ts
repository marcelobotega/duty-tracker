import { toast, type Toaster } from '~/toast'
import { isApiError, messageForError } from './errors'

/**
 * Reports a failed mutation, in one place and in one of two ways: a failure that names fields
 * belongs to the form that sent the payload (it carries `details`, keyed by field, so the screen
 * marks the input or row), and everything else is a toast. A mutation that calls this in `onError`
 * therefore needs no per-screen error rendering.
 *
 * The toaster is a parameter only so a suite can pass its own queue; a mutation calls this with the
 * two arguments it has and reaches the window's surface.
 */
export function reportFailure(error: unknown, title: string, toaster: Toaster = toast): void {
  if (isApiError(error) && error.details.length > 0) {
    return
  }

  toaster(title, { variant: 'failure', description: messageForError(error) })
}

/** A write that landed: the confirmation every mutation's `onSuccess` shows. */
export function reportSuccess(title: string, toaster: Toaster = toast): void {
  toaster(title)
}

import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ToastRegion from '~/components/ToastRegion.vue'
import { createToaster, SUCCESS_DURATION, toast as windowToast, type Toaster } from '~/toast'
import { appPlugins } from './support/app'

/**
 * The toaster's contract (#605): two lifetimes, one per surface. A failure waits for the reader
 * behind a `Dismiss`; a second failure replaces it rather than stacking. A success is a label with
 * no action that leaves after four seconds. `toast()` is callable before anything mounts, which is
 * the whole point of a queue that a region later renders.
 *
 * Each suite gets its own `createToaster()`: the window's queue is shared, and a test that used it
 * would race every other one.
 */
let wrapper: ReturnType<typeof mount> | undefined
let toaster: Toaster | undefined

function render(instance?: Toaster) {
  wrapper = mount(ToastRegion, {
    attachTo: document.body,
    props: instance ? { toaster: instance } : {},
    global: { plugins: appPlugins() }
  })
}

function shown(): string {
  const region = wrapper?.find('.app-toast-region')

  return region?.exists() ? region.text() : ''
}

function dismissButtons() {
  return wrapper?.findAll('button').filter((button) => button.text() === 'Dismiss') ?? []
}

afterEach(() => {
  wrapper?.unmount()
  toaster?.queue.dismiss()
  windowToast.queue.dismiss()
  wrapper = undefined
  toaster = undefined
  document.body.innerHTML = ''
  vi.useRealTimers()
})

describe('the toaster', () => {
  it('renders a toast called before its region mounts', async () => {
    windowToast('Incident deleted')

    render()
    await flushPromises()

    expect(shown()).toContain('Incident deleted')
  })

  it('replaces a persistent failure rather than stacking a second one', async () => {
    toaster = createToaster()
    toaster('Incident was not saved', { variant: 'failure', description: 'The row was reverted' })

    render(toaster)
    await flushPromises()
    expect(shown()).toContain('Incident was not saved')

    toaster('Period was not saved', { variant: 'failure', description: 'The period is unchanged' })
    await flushPromises()

    expect(shown()).toContain('Period was not saved')
    expect(shown()).not.toContain('Incident was not saved')
    expect(dismissButtons()).toHaveLength(1)
  })

  it('keeps a failure until the reader dismisses it', async () => {
    vi.useFakeTimers()
    toaster = createToaster()
    toaster('Incident was not saved', { variant: 'failure' })

    render(toaster)
    await flushPromises()
    await vi.advanceTimersByTimeAsync(SUCCESS_DURATION * 10)
    await flushPromises()

    expect(shown()).toContain('Incident was not saved')

    dismissButtons()[0]?.trigger('click')
    await flushPromises()

    expect(shown()).not.toContain('Incident was not saved')
  })

  it('shows the ready update persistently with Restart & Apply and Dismiss', async () => {
    vi.useFakeTimers()
    toaster = createToaster()
    const applied = vi.fn()
    toaster('Update ready', {
      variant: 'update',
      description: 'Version 1.2.0 is ready to install',
      apply: applied
    })

    render(toaster)
    await flushPromises()

    expect(shown()).toContain('Update ready')
    expect(shown()).toContain('Version 1.2.0 is ready to install')
    await vi.advanceTimersByTimeAsync(SUCCESS_DURATION * 10)
    await flushPromises()
    expect(shown()).toContain('Update ready')

    const action = wrapper?.findAll('button').find((button) => button.text() === 'Restart & Apply')
    expect(action).toBeDefined()
    await action?.trigger('click')
    await flushPromises()

    expect(applied).toHaveBeenCalledTimes(1)
  })

  it('dismisses a success on its own after four seconds, with no action', async () => {
    vi.useFakeTimers()
    toaster = createToaster()
    toaster('Incident deleted')

    render(toaster)
    await flushPromises()

    expect(shown()).toContain('Incident deleted')
    expect(dismissButtons()).toHaveLength(0)

    await vi.advanceTimersByTimeAsync(SUCCESS_DURATION - 1)
    await flushPromises()
    expect(shown()).toContain('Incident deleted')

    await vi.advanceTimersByTimeAsync(1)
    await flushPromises()
    expect(shown()).not.toContain('Incident deleted')
  })
})

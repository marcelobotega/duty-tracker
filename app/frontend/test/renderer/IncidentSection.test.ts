import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Incident } from '../../src/contract/incident'
import type { WailsOperationName } from '~/bridge/operationNames'
import IncidentSection from '~/components/IncidentSection.vue'
import { appPlugins } from './support/app'
import { INCIDENT, INCIDENT_OVERTIME, PERIOD } from './support/data'
import { failure, installMockBridge, success, type BridgeHandler } from './support/mock-bridge'

/**
 * The section is mounted on its own: the period page's own `<RouterView>` renders the page a second
 * time when the route names it, and this suite is about the list's pagination, not the routing.
 */
const SECOND: Incident = {
  ...INCIDENT,
  id: 8,
  name: 'INC-1982 Pager storm',
  startDateTime: '2026-01-08T02:00:00',
  endDateTime: '2026-01-08T04:00:00'
}

/** The observer `useInfiniteList` creates, under the test's control, so a page can be asked for. */
class FakeIntersectionObserver {
  static readonly instances: FakeIntersectionObserver[] = []

  private readonly callback: (entries: { isIntersecting: boolean }[]) => void

  constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
    this.callback = callback
    FakeIntersectionObserver.instances.push(this)
  }

  observe(): void {}

  disconnect(): void {}

  /** What scrolling the sentinel into view does. */
  intersect(): void {
    this.callback([{ isIntersecting: true }])
  }
}

function page(incidents: readonly Incident[], pageNumber: number, totalPages: number) {
  return {
    content: [...incidents],
    page: pageNumber,
    size: 20,
    totalElements: totalPages * 20,
    totalPages
  }
}

async function mountSection(
  answers: Partial<Record<WailsOperationName, BridgeHandler>>,
  attachToBody = false
) {
  installMockBridge({
    'incidents:list': () => success(page([INCIDENT], 0, 1)),
    'incidents:calculate': () => success(INCIDENT_OVERTIME),
    ...answers
  })

  const wrapper = mount(IncidentSection, {
    props: { period: PERIOD },
    global: { plugins: appPlugins() },
    attachTo: attachToBody ? document.body : undefined
  })

  await flushPromises()

  return wrapper
}

function observer(): FakeIntersectionObserver {
  const created = FakeIntersectionObserver.instances.at(-1)

  if (created === undefined) {
    throw new Error('the list created no observer, so it cannot be asked for another page')
  }

  return created
}

afterEach(() => {
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

describe('IncidentSection pagination', () => {
  it('keeps the rows it has when a later page fails, and reads it again on request', async () => {
    vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver)

    let secondPageFails = true

    const wrapper = await mountSection({
      'incidents:list': (payload) => {
        const { page: pageNumber } = payload as { page: number }

        if (pageNumber === 0) {
          return success(page([INCIDENT], 0, 2))
        }

        return secondPageFails
          ? failure('INTERNAL', 'The page could not be read')
          : success(page([SECOND], 1, 2))
      }
    })

    observer().intersect()
    await flushPromises()

    // The row the first page answered is still on screen: a failed page does not empty the list.
    expect(wrapper.find(`[data-test="incident-row-${INCIDENT.id}"]`).exists()).toBe(true)
    expect(wrapper.get('[data-test="incidents-page-error"]').text()).toContain(
      'The page could not be read'
    )

    secondPageFails = false

    await wrapper.get('[data-test="incidents-retry"]').trigger('click')
    await flushPromises()

    expect(wrapper.find(`[data-test="incident-row-${SECOND.id}"]`).exists()).toBe(true)
    expect(wrapper.find('[data-test="incidents-page-error"]').exists()).toBe(false)
  })

  it('shows only the refusal when the first page is the one that failed', async () => {
    const wrapper = await mountSection({
      'incidents:list': () => failure('INTERNAL', 'The page could not be read')
    })

    expect(wrapper.text()).toContain('The incidents could not be read')
    expect(wrapper.text()).toContain('The page could not be read')
    expect(wrapper.find('[data-test="no-incidents"]').exists()).toBe(false)
    expect(wrapper.find('[data-test="incidents-page-error"]').exists()).toBe(false)
  })
})

describe('IncidentSection card grid', () => {
  it('offers the log action from the grid tile and opens the create sheet', async () => {
    const wrapper = await mountSection({}, true)

    await wrapper.get('.app-incident-add__button').trigger('click')
    await flushPromises()

    expect(document.body.textContent).toContain('Log incident')
    expect(document.body.querySelector('[data-test="incident-name"]')).not.toBeNull()
  })

  it('shows the named empty state when the period has no incidents', async () => {
    const wrapper = await mountSection({ 'incidents:list': () => success(page([], 0, 0)) }, true)
    const empty = wrapper.get('[data-test="no-incidents"]')

    expect(empty.text()).toContain('No incidents logged for this period.')
    expect(wrapper.find('.app-incident-grid').exists()).toBe(false)
  })
})

describe('IncidentSection incident name', () => {
  it('opens the edit dialog for the incident whose name is clicked', async () => {
    const wrapper = await mountSection({}, true)
    const nameButton = wrapper.get(`[data-test="incident-row-${INCIDENT.id}"]`)

    expect(nameButton.element.tagName).toBe('BUTTON')
    expect(nameButton.attributes('type')).toBe('button')
    expect(nameButton.text()).toBe(INCIDENT.name)

    await nameButton.trigger('click')
    await flushPromises()

    const name = document.body.querySelector('[data-test="incident-name"]') as HTMLInputElement | null

    expect(document.body.textContent).toContain('Edit incident')
    expect(name?.value).toBe(INCIDENT.name)
  })
})

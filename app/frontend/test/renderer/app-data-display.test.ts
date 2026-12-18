import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { defineComponent, h, type DefineComponent } from 'vue'
import AppDataDisplay from '~/components/AppDataDisplay.vue'
import type { DataDisplayColumn } from '~/types/data-display'
import { appPlugins } from './support/app'

/**
 * AppDataDisplay's contract (#604): the designed table every list becomes. It is a real table —
 * `thead`/`tbody`/`tfoot`, `scope="col"`, no role overrides — because the report is read line by line
 * and screen readers depend on it, and it is dressed by the classes in `assets/css/app.css`.
 *
 * The suite proves the semantics and the anatomy the wrapper owns: the empty sentence, the em dash,
 * the figure style, the tooltip on truncating text, the total row, the actions column and the group
 * heading. The look those classes carry is `app.css`'s, which the app's entry imports.
 */
const COLUMNS: DataDisplayColumn[] = [
  { key: 'date', label: 'Date', width: 96, align: 'start' },
  { key: 'hours', label: 'Hours', width: 112, align: 'end', figure: true },
  { key: 'amount', label: 'Amount', width: 96, align: 'end', figure: true }
]

const ROWS = [
  { id: 'one', date: '1 Dec 2025', hours: '7', amount: '€16.08' },
  { id: 'two', date: '2 Dec 2025', hours: '15', amount: '€34.46' }
]

// `mount` instantiates the generic display with its `object` constraint, which makes the string
// form of `rowKey` unreachable; a screen's own row type is what makes it real. The cast restores the
// runtime component's props for the suite.
const Display = AppDataDisplay as unknown as DefineComponent

function render(
  props: Record<string, unknown> = {},
  slots: Record<string, (...args: never[]) => ReturnType<typeof h>> = {}
) {
  return mount(Display, {
    props: { columns: COLUMNS, rows: ROWS, rowKey: 'id', ...props },
    slots,
    global: { plugins: appPlugins() }
  })
}

describe('AppDataDisplay', () => {
  it('is a real table: thead, tbody and scope="col" on every header', () => {
    const wrapper = render()

    expect(wrapper.element.tagName).toBe('TABLE')
    expect(wrapper.find('thead').exists()).toBe(true)
    expect(wrapper.find('tbody').exists()).toBe(true)

    const headers = wrapper.findAll('thead th')

    expect(headers.map((header) => header.text())).toEqual(['Date', 'Hours', 'Amount'])
    expect(headers.every((header) => header.attributes('scope') === 'col')).toBe(true)
  })

  it('sets no role override anywhere', () => {
    const wrapper = render({ total: { label: 'Total', amount: '€50.54' } }, {
      'row-actions': () => h('button', 'Edit')
    })

    expect(wrapper.findAll('[role]')).toHaveLength(0)
  })

  it('prints each row in the columns it is given, in order', () => {
    const rows = render().findAll('tbody tr')

    expect(rows).toHaveLength(2)
    expect(rows[0].findAll('td').map((cell) => cell.text())).toEqual([
      '1 Dec 2025',
      '7',
      '€16.08'
    ])
    expect(rows[1].findAll('td').map((cell) => cell.text())).toEqual([
      '2 Dec 2025',
      '15',
      '€34.46'
    ])
  })

  it('takes a column width as a fixed width and never a percentage', () => {
    const cols = render().findAll('colgroup col')

    expect(cols).toHaveLength(3)
    expect(cols[0].attributes('style')).toContain('96px')
    expect(cols[1].attributes('style')).toContain('112px')
  })

  it('keeps the header and prints the one sentence at row height when the body is empty', () => {
    const wrapper = render({ rows: [], empty: 'No overtime in this period.' })
    const empty = wrapper.find('tbody .app-data-display__empty')

    expect(wrapper.findAll('thead th')).toHaveLength(3)
    expect(empty.exists()).toBe(true)
    expect(empty.text()).toBe('No overtime in this period.')
    expect(empty.attributes('colspan')).toBe('3')
  })

  it('prints an em dash for a cell with no value, never a blank box', () => {
    const wrapper = render({
      rows: [{ id: 'one', date: '', hours: null, amount: undefined }]
    })
    const cells = wrapper.findAll('tbody td')

    expect(cells.map((cell) => cell.text())).toEqual(['—', '—', '—'])
    expect(cells.every((cell) => cell.attributes('title') === undefined)).toBe(true)
  })

  it('prints a zero, which is a value and not an absence', () => {
    const wrapper = render({ rows: [{ id: 'one', date: '1 Dec 2025', hours: '0', amount: '€0.00' }] })

    expect(wrapper.findAll('tbody td').map((cell) => cell.text())).toEqual([
      '1 Dec 2025',
      '0',
      '€0.00'
    ])
  })

  it('right-aligns and marks a figure column', () => {
    const wrapper = render()
    const cells = wrapper.findAll('tbody td')

    expect(cells[0].attributes('data-align')).toBe('start')
    expect(cells[1].attributes('data-align')).toBe('end')
    expect(cells[1].classes()).toContain('app-data-display__cell--figure')
    expect(cells[0].classes()).not.toContain('app-data-display__cell--figure')
  })

  it('gives truncating text a tooltip holding the whole value', () => {
    const long = 'Monday to Sunday, standby allowance, company day with a very long name indeed'
    const wrapper = render({ rows: [{ id: 'one', date: long, hours: '7', amount: '€16.08' }] })
    const cell = wrapper.find('tbody td')

    expect(cell.classes()).toContain('app-data-display__cell')
    expect(cell.attributes('title')).toBe(long)
    expect(cell.text()).toBe(long)
  })

  it('lets a screen replace a cell and hands it the row and the value', () => {
    const seen: { row?: unknown; value?: unknown } = {}
    const wrapper = render(
      { rows: [{ id: 'one', date: '1 Dec 2025', hours: '15', amount: '€16.08' }] },
      {
        'cell-hours': (scope: { row: unknown; value: unknown }) => {
          Object.assign(seen, scope)

          return h('span', { class: 'own' }, `${scope.value} · capped`)
        }
      }
    )

    expect(wrapper.find('tbody .own').text()).toBe('15 · capped')
    expect(seen.value).toBe('15')
    expect(seen.row).toMatchObject({ id: 'one', hours: '15' })
  })

  it('renders the total row in a tfoot, the label word and the amount a figure', () => {
    const wrapper = render({ total: { label: 'Total', amount: '€50.54' } })
    const footer = wrapper.find('tfoot')

    expect(footer.exists()).toBe(true)
    expect(footer.find('.app-data-display__total-label').text()).toBe('Total')
    expect(footer.find('.app-data-display__total-amount').text()).toBe('€50.54')
    expect(footer.find('.app-data-display__total-label').attributes('colspan')).toBe('2')
  })

  it('keeps the row actions out of the amount\'s way in the footer', () => {
    const wrapper = render(
      { total: { label: 'Total', amount: '€50.54' } },
      { 'row-actions': () => h('button', 'Edit') }
    )
    const footer = wrapper.findAll('tfoot td')

    expect(footer.map((cell) => cell.attributes('colspan'))).toEqual(['2', undefined, undefined])
    expect(footer[2].classes()).toContain('app-data-display__total-actions')
  })

  it('has no tfoot when there is no total', () => {
    expect(render().find('tfoot').exists()).toBe(false)
  })

  it('renders row actions in their own 44 px column, only when the slot is given', () => {
    const without = render()

    expect(without.findAll('thead th')).toHaveLength(3)
    expect(without.find('.app-data-display__actions').exists()).toBe(false)

    const wrapper = render({}, { 'row-actions': () => h('button', 'Edit') })
    const actions = wrapper.findAll('tbody .app-data-display__actions')

    expect(actions).toHaveLength(2)
    expect(actions[0].find('button').text()).toBe('Edit')
    expect(wrapper.find('thead th.app-data-display__actions').attributes('aria-label')).toBe(
      'Actions'
    )
  })

  it('adds the actions column when a parent provides the slot after the first render', async () => {
    const Host = defineComponent({
      props: { show: { type: Boolean, default: false } },
      setup(props) {
        return () =>
          h(
            Display,
            { columns: COLUMNS, rows: ROWS, rowKey: 'id' },
            props.show
              ? {
                  'row-actions': ({ row }: { row: { id: string } }) =>
                    h('button', `Edit ${row.id}`)
                }
              : {}
          )
      }
    })
    const wrapper = mount(Host, { global: { plugins: appPlugins() } })

    expect(wrapper.find('.app-data-display__actions').exists()).toBe(false)

    await wrapper.setProps({ show: true })

    expect(wrapper.findAll('tbody .app-data-display__actions')).toHaveLength(2)
    expect(wrapper.find('tbody .app-data-display__actions button').text()).toBe('Edit one')
  })

  it('keeps the total label when the display has only one column', () => {
    const wrapper = render({
      columns: [{ key: 'name', label: 'Name', align: 'start' }],
      rows: [{ id: 'one', name: 'Standby' }],
      total: { label: 'Total', amount: '€50.54' }
    })
    const footer = wrapper.findAll('tfoot td')

    expect(footer).toHaveLength(1)
    expect(footer[0].text()).toContain('Total')
    expect(footer[0].text()).toContain('€50.54')
  })

  it('renders a group heading across the columns when a row carries one', () => {
    const wrapper = render({
      rows: [
        { group: 'Monday to Saturday' },
        { id: 'one', date: '1 Dec 2025', hours: '7', amount: '€16.08' },
        { group: 'Sunday / Holiday' },
        { id: 'two', date: '4 Dec 2025', hours: '24', amount: '€55.14' }
      ]
    })
    const headings = wrapper.findAll('tbody .app-data-display__group')

    expect(headings).toHaveLength(2)
    expect(headings[0].text()).toBe('Monday to Saturday')
    expect(headings[0].find('th').attributes('colspan')).toBe('3')
    expect(wrapper.findAll('tbody tr')).toHaveLength(4)
  })


  it('puts a sort on the column header and asks the screen for the order it clicked', async () => {
    const wrapper = render({
      columns: COLUMNS.map((column) =>
        column.key === 'date' ? { ...column, sortable: true } : column
      ),
      sort: { key: 'date', direction: 'descending' }
    })
    const header = wrapper.get('thead th')

    expect(header.attributes('aria-sort')).toBe('descending')

    const control = header.get('button')

    expect(control.text()).toContain('Date')

    await control.trigger('click')

    // The display never sorts on its own: it names the column and the screen decides the order.
    expect(wrapper.emitted('sort')).toEqual([['date']])
  })

  it('marks a sortable header the list is not sorted by as none', () => {
    const wrapper = render({
      columns: COLUMNS.map((column) =>
        column.key === 'date' ? { ...column, sortable: true } : column
      )
    })

    expect(wrapper.get('thead th').attributes('aria-sort')).toBe('none')
    expect(wrapper.get('thead th').find('button').exists()).toBe(true)
    // A header that is not sortable is text, not a control.
    expect(wrapper.findAll('thead th')[1]?.find('button').exists()).toBe(false)
  })
})

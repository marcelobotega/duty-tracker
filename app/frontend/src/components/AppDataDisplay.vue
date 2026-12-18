<script setup lang="ts" generic="Row extends object">
import { computed, useSlots } from 'vue'
import AppIcon from '~/components/AppIcon.vue'
import type {
  DataDisplayColumn,
  DataDisplayRowKey,
  DataDisplaySort,
  DataDisplayTotal
} from '~/types/data-display'

/**
 * The designed table every list becomes (#604), from `docs/design/data-display.md`. It owns the
 * sticky opaque header, the fixed row height, the group heading, the hairline rules, truncation with
 * a tooltip (never wrapping), the hover wash, rows actions on hover and focus-within, right-aligned
 * tabular figures, the total row and the empty line. It does not own paging, virtualising or
 * filtering: a long list is the screen's.
 *
 * It stays a real table — `thead`/`tbody`/`tfoot`, `scope="col"`, no role overrides — because the
 * report is read line by line and screen readers depend on it. A screen fills a cell through
 * `#cell-{key}` (scoped with the row and the cell's value) and the row's actions through
 * `#row-actions` (scoped with the row); everything else is the wrapper's.
 *
 * A cell with no value prints `—` rather than a blank box, because a blank cell reads as something
 * the calculation forgot. A row that carries a `group` string is a group heading across every
 * column: the report groups its standby lines by rate type that way, and it is the one second row
 * height in the system.
 */
const props = defineProps<{
  columns: DataDisplayColumn[]
  rows: Row[]
  rowKey: DataDisplayRowKey<Row>
  total?: DataDisplayTotal
  empty?: string
  /** The order the rows are already in; a sortable header is a request, never the sort itself. */
  sort?: DataDisplaySort
}>()

const emit = defineEmits<{ sort: [key: string] }>()

const slots = useSlots()

// Slot presence is read on every render, not cached in a computed: a parent may withhold the
// actions slot at first and provide it later, and `useSlots()` is not a reactive source.
const hasActions = () => Boolean(slots['row-actions'])
const columnCount = () => props.columns.length + (hasActions() ? 1 : 0)

/** The amount closes the display: the label spans every column before it, the actions stay last. */
const totalLabelSpan = computed(() => props.columns.length - 1)

/** The header's own state: `aria-sort` is what a reader hears on a sortable column. */
function ariaSortOf(column: DataDisplayColumn): 'ascending' | 'descending' | 'none' | undefined {
  if (!column.sortable) {
    return undefined
  }

  return props.sort?.key === column.key ? props.sort.direction : 'none'
}

function isSortedBy(column: DataDisplayColumn): boolean {
  return column.sortable === true && props.sort?.key === column.key
}

function valueOf(row: Row, key: string): unknown {
  return (row as Record<string, unknown>)[key]
}

/** A word on the row itself is a group heading, not a column value. */
function groupOf(row: Row): string | undefined {
  const group = (row as Record<string, unknown>).group

  return typeof group === 'string' && group.trim() !== '' ? group : undefined
}

function isBlank(value: unknown): boolean {
  return value === null || value === undefined || (typeof value === 'string' && value.trim() === '')
}

function textOf(value: unknown): string {
  return isBlank(value) ? '—' : String(value)
}

/** The tooltip a cell carries: the whole value, and nothing when there is no value. */
function titleOf(value: unknown): string | undefined {
  return isBlank(value) ? undefined : String(value)
}

// A group row has no key of its own, and a data row's key may be a number as small as a group's
// position, so the two shapes are kept apart to leave every sibling key unique.
function keyOf(row: Row, index: number): string {
  if (groupOf(row)) {
    return `group-${index}`
  }

  const key = (row as Record<string, unknown>)[props.rowKey]

  return typeof key === 'string' || typeof key === 'number' ? `row-${key}` : `index-${index}`
}

</script>

<template>
  <table class="app-data-display">
    <colgroup>
      <col
        v-for="column in columns"
        :key="column.key"
        :style="column.width === undefined ? undefined : { width: `${column.width}px` }"
      >
      <col
        v-if="hasActions()"
        class="app-data-display__actions-column"
      >
    </colgroup>
    <thead>
      <tr>
        <th
          v-for="column in columns"
          :key="column.key"
          scope="col"
          class="app-data-display__head"
          :data-align="column.align"
          :aria-sort="ariaSortOf(column)"
        >
          <button
            v-if="column.sortable"
            type="button"
            class="app-data-display__sort"
            :data-test="`sort-${column.key}`"
            @click="emit('sort', column.key)"
          >
            {{ column.label }}
            <AppIcon
              name="chevronDown"
              class="app-data-display__sort-icon"
              :data-direction="isSortedBy(column) ? sort?.direction : undefined"
            />
          </button>
          <template v-else>
            {{ column.label }}
          </template>
        </th>
        <th
          v-if="hasActions()"
          scope="col"
          class="app-data-display__head app-data-display__actions"
          aria-label="Actions"
        />
      </tr>
    </thead>
    <tbody>
      <template
        v-for="(row, index) in rows"
        :key="keyOf(row, index)"
      >
        <tr
          v-if="groupOf(row)"
          class="app-data-display__group"
        >
          <th
            scope="colgroup"
            :colspan="columnCount()"
          >
            {{ groupOf(row) }}
          </th>
        </tr>
        <tr
          v-else
          class="app-data-display__row"
        >
          <td
            v-for="column in columns"
            :key="column.key"
            class="app-data-display__cell"
            :class="{ 'app-data-display__cell--figure': column.figure }"
            :data-align="column.align"
            :title="titleOf(valueOf(row, column.key))"
          >
            <slot
              :name="`cell-${column.key}`"
              :row="row"
              :value="valueOf(row, column.key)"
            >
              {{ textOf(valueOf(row, column.key)) }}
            </slot>
          </td>
          <td
            v-if="hasActions()"
            class="app-data-display__actions"
          >
            <slot
              name="row-actions"
              :row="row"
            />
          </td>
        </tr>
      </template>
      <tr v-if="rows.length === 0 && empty">
        <td
          class="app-data-display__empty"
          :colspan="columnCount()"
        >
          {{ empty }}
        </td>
      </tr>
    </tbody>
    <tfoot v-if="total">
      <tr>
        <td
          v-if="totalLabelSpan > 0"
          class="app-data-display__total-label"
          :colspan="totalLabelSpan"
        >
          {{ total.label }}
        </td>
        <td class="app-data-display__total-amount">
          <span
            v-if="totalLabelSpan === 0"
            class="app-data-display__total-inline-label"
          >{{ total.label }}</span>
          {{ total.amount }}
        </td>
        <td
          v-if="hasActions()"
          class="app-data-display__total-actions"
        />
      </tr>
    </tfoot>
  </table>
</template>

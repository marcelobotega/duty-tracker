<script setup lang="ts">
import AllowanceCell from '~/components/AllowanceCell.vue'
import AppDataDisplay from '~/components/AppDataDisplay.vue'
import type { PivotRow, SlotDraft } from '~/utils/compensation'
import type { DataDisplayColumn } from '~/types/data-display'

/**
 * The allowance table (#503, #612): one row per slot, one column per overtime day type — the pivot
 * the pane shows, so a slot's three percentages read side by side instead of in 72 separate rows.
 *
 * A slot with only some of its day types stays a row, and the missing cells offer the add sheet
 * rather than an empty gap, because a table that hid them would hide the work. The display owns the
 * header, the row rhythm and the hover wash; the cells are `AllowanceCell`'s.
 */
defineProps<{
  rows: PivotRow[]
  save: (id: number, percentage: string) => Promise<void>
  add: (draft: SlotDraft) => void
}>()

const COLUMNS: DataDisplayColumn[] = [
  { key: 'slot', label: 'Time slot', width: 140, align: 'start' },
  { key: 'weekday', label: 'Monday to Friday', align: 'start' },
  { key: 'saturday', label: 'Saturday', align: 'start' },
  { key: 'sundayHoliday', label: 'Sunday / Holiday', align: 'start' }
]

/**
 * The rows the display draws. A cell is an object rather than a value, so the row keeps the cell for
 * the slot and prints nothing in the column itself: the cell component is what the reader sees, and
 * a row's whole object is not a tooltip.
 */
const rowsOf = (rows: PivotRow[]): (PivotRow & { cells: PivotRow })[] =>
  rows.map((row) => ({ ...row, cells: row }))
</script>

<template>
  <AppDataDisplay
    :columns="COLUMNS"
    :rows="rowsOf(rows)"
    row-key="slot"
    data-test="allowance-table"
  >
    <template #cell-weekday="{ row }">
      <AllowanceCell
        day-type="WEEKDAY"
        :time-from="row.timeFrom"
        :time-to="row.timeTo"
        :cell="row.cells.weekday"
        :save="save"
        :add="add"
      />
    </template>

    <template #cell-saturday="{ row }">
      <AllowanceCell
        day-type="SATURDAY"
        :time-from="row.timeFrom"
        :time-to="row.timeTo"
        :cell="row.cells.saturday"
        :save="save"
        :add="add"
      />
    </template>

    <template #cell-sundayHoliday="{ row }">
      <AllowanceCell
        day-type="SUNDAY_HOLIDAY"
        :time-from="row.timeFrom"
        :time-to="row.timeTo"
        :cell="row.cells.sundayHoliday"
        :save="save"
        :add="add"
      />
    </template>
  </AppDataDisplay>
</template>

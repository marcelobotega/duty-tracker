<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { fieldErrors, messageForError } from '~/api'
import AppButton from '~/components/AppButton.vue'
import {
  DAY_TYPE_LABELS,
  displayPercentage,
  parseRatePercentage,
  PERCENTAGE_COMPLAINT,
  type DayTypeCell,
  type SlotDraft
} from '~/utils/compensation'

/**
 * One cell of the allowance table (#503): the percentage the table edits, or the add affordance when
 * the table has no row for this day type in this slot.
 *
 * The edit is an explicit state machine — `idle`, `editing`, `saving` — not four independent flags,
 * which could cancel or double-trigger a save when blur and a key arrived together
 * (#189). Enter, Tab and blur all call the same `commit`, which only runs from `editing`, so one
 * value is written once; Escape and blur after it leave nothing to commit. A refused save keeps the
 * input open on the value that was refused, so a correction is a correction and not a retype.
 *
 * A value the table already holds is not a write, whatever it is: a stored percentage above the
 * screen's range — the operation accepts more — can still be opened and closed.
 */
const props = defineProps<{
  dayType: SlotDraft['overtimeDayType']
  /** `'HH:mm'`, the slot this cell belongs to. */
  timeFrom: string
  timeTo: string
  /** `null` when the table has no row for this day type in this slot. */
  cell: DayTypeCell | null
  save: (id: number, percentage: string) => Promise<void>
  add: (draft: SlotDraft) => void
}>()

type EditState = 'idle' | 'editing' | 'saving'

const state = ref<EditState>('idle')
const draft = ref('')
const complaint = ref<string | null>(null)
const editor = ref<HTMLInputElement | null>(null)

/** The input's own id, so its label can name it: a cell has no room for a visible one. */
const inputId = computed(() =>
  props.cell === null ? `allowance-${props.dayType}-${props.timeFrom}` : `allowance-rate-${props.cell.id}`
)

const inputLabel = computed(
  () => `Percentage for ${DAY_TYPE_LABELS[props.dayType]} ${props.timeFrom}–${props.timeTo}`
)

// `autofocus` is refused by the accessibility contract (Web:S9379); opening the editor is what
// moves focus, once the input exists.
watch(state, async (next) => {
  if (next === 'editing') {
    await nextTick()
    editor.value?.focus()
  }
})

const shown = computed(() =>
  props.cell === null ? '' : `${displayPercentage(props.cell.percentage)}%`
)

function start(): void {
  if (props.cell === null || state.value !== 'idle') {
    return
  }

  draft.value = displayPercentage(props.cell.percentage)
  complaint.value = null
  state.value = 'editing'
}

async function commit(): Promise<void> {
  if (state.value !== 'editing' || props.cell === null) {
    return
  }

  const text = draft.value.trim()

  // The value the table already holds is not a write: closing the input is the whole answer.
  if (text === displayPercentage(props.cell.percentage)) {
    state.value = 'idle'

    return
  }

  const percentage = parseRatePercentage(text)

  if (percentage === null) {
    complaint.value = PERCENTAGE_COMPLAINT

    return
  }

  state.value = 'saving'

  try {
    await props.save(props.cell.id, percentage)
    state.value = 'idle'
  } catch (error) {
    // A refusal that names the percentage is that input's complaint; anything else says what the
    // failure said. Either way the input stays open on the refused value.
    complaint.value = fieldErrors(error).percentage ?? messageForError(error)
    state.value = 'editing'
  }
}

function cancel(): void {
  if (state.value === 'saving') {
    return
  }

  state.value = 'idle'
  complaint.value = null
}
</script>

<template>
  <div class="app-allowance__cell-wrap">
    <AppButton
      v-if="cell === null"
      size="compact"
      variant="ghost"
      icon="create"
      :aria-label="`Add a ${DAY_TYPE_LABELS[dayType]} slot from ${timeFrom} to ${timeTo}`"
      :data-test="`add-${dayType}-${timeFrom}`"
      @click="add({ overtimeDayType: dayType, timeFrom, timeTo })"
    />

    <template v-else-if="state !== 'idle'">
      <label
        :for="inputId"
        class="app-allowance__label"
      >{{ inputLabel }}</label>
      <input
        :id="inputId"
        ref="editor"
        v-model="draft"
        class="app-allowance__input"
        inputmode="decimal"
        :aria-label="inputLabel"
        :disabled="state === 'saving'"
        :data-test="`edit-${cell.id}`"
        @keyup.enter="commit"
        @keydown.esc="cancel"
        @blur="commit"
      >
    </template>

    <button
      v-else
      type="button"
      class="app-allowance__cell"
      :data-test="`cell-${cell.id}`"
      @click="start"
    >
      {{ shown }}
    </button>

    <p
      v-if="complaint !== null"
      class="app-allowance__error"
      :data-test="`cell-error-${cell?.id ?? dayType}`"
    >
      {{ complaint }}
    </p>
  </div>
</template>

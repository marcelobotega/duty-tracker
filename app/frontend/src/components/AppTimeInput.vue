<script setup lang="ts">
import {
  createListboxController,
  Listbox,
  ListboxItem,
  type ListboxController
} from '@ui-sdk/vue/listbox'
import { Popover, PopoverContent, PopoverTrigger } from '@ui-sdk/vue/popover'
import { TimeInput } from '@ui-sdk/vue/time-input'
import { computed, nextTick, ref, watch } from 'vue'
import AppIcon from '~/components/AppIcon.vue'

/**
 * The app's one time entrance: ui-sdk's `TimeInput` at minute granularity on a 24-hour clock,
 * writing the stored `HH:MM` text. The period and incident fields' time half and every Settings
 * time (`Working hours`, the allowance slots) enter through here, so the locale, the clock and
 * the granularity are this wrapper's decision and never a screen's.
 *
 * The model is text — an empty string is no time yet, never a midnight invented for it — so no
 * date library is imported and no machine zone can move a value.
 *
 * The clock trigger opens a 24-hour hour/minute popover, the part having no picker of its
 * own. The panel is anchored to this field's root, not to the 28 px trigger at its end, so
 * it opens below the whole input instead of spilling right from the trigger. Each column is
 * a Listbox with manual activation: arrow keys browse, a press chooses. It publishes only a
 * whole chosen time; closing halfway changes nothing. A minute press is handled on the item
 * itself as well as through the list's selection change, because pressing the minute already
 * shown changes no selection and `@value-change` does not fire for it: after a new hour is
 * picked, re-choosing the shown minute must still complete the time.
 */
const props = defineProps<{
  id?: string
  name?: string
  required?: boolean
  disabled?: boolean
}>()

const model = defineModel<string>({ required: true })

/** The TimeInput's `string | null` value over the text model: empty text is no time yet. */
const timeValue = computed<string | null>({
  get: () => (model.value === '' ? null : model.value),
  set: (value) => {
    model.value = value ?? ''
  }
})

const HOURS = Array.from({ length: 24 }, (_, hour) => String(hour).padStart(2, '0'))
const MINUTES = Array.from({ length: 60 }, (_, minute) => String(minute).padStart(2, '0'))

const open = ref(false)

/** The field's root: the popover's anchor, so the panel opens below the input as a whole. */
const anchor = ref<HTMLElement | null>(null)

const hour = computed(() => model.value.slice(0, 2) || null)
const minute = computed(() => model.value.slice(3, 5) || null)

/** The halves picked in this opening of the popover, until they make a whole time. */
const pickedHour = ref<string | null>(null)
const pickedMinute = ref<string | null>(null)
const shownHour = computed(() => pickedHour.value ?? hour.value)
const shownMinute = computed(() => pickedMinute.value ?? minute.value)

const hourController = createListboxController()
const minuteController = createListboxController()

function pickHour(value: string | null): void {
  if (value === null) {
    return
  }

  pickedHour.value = value

  if (pickedMinute.value !== null) {
    publish(value, pickedMinute.value)
  } else {
    focusColumn(minuteController, shownMinute.value ?? '00')
  }
}

function pickMinute(value: string | null): void {
  // One press can report through both the item and the list's selection change. The first
  // report that completes a time publishes and closes the popover, so a second report of
  // the same press finds it closed and must not publish again.
  if (value === null || !open.value) {
    return
  }

  pickedMinute.value = value

  const chosenHour = pickedHour.value ?? hour.value

  if (chosenHour !== null) {
    publish(chosenHour, value)
  } else {
    focusColumn(hourController, shownHour.value ?? '00')
  }
}

/** A minute option's keyboard activation (Space/Enter in manual activation); click is separate. */
function activateMinuteOnKeydown(value: string, event: KeyboardEvent): void {
  if (event.key === ' ' || event.key === 'Enter') {
    event.preventDefault()
    pickMinute(value)
  }
}

function publish(pickedHourValue: string, pickedMinuteValue: string): void {
  model.value = `${pickedHourValue}:${pickedMinuteValue}`
  open.value = false
}

/** Highlight a choice in a column — scrolled into view by the listbox — and move focus onto it. */
function focusColumn(controller: ListboxController, value: string): void {
  void nextTick(() => {
    controller.highlight(value)
    controller.focus()
  })
}

watch(open, (isOpen) => {
  if (isOpen) {
    pickedHour.value = null
    pickedMinute.value = null
    focusColumn(hourController, hour.value ?? '00')
  }
})
</script>

<template>
  <div
    ref="anchor"
    class="app-time"
  >
    <TimeInput
      :id="id"
      v-model:value="timeValue"
      :name="name"
      granularity="minute"
      :hour-cycle="24"
      locale="en-GB"
      :required="required"
      :disabled="disabled"
    />

    <Popover v-model:open="open">
      <PopoverTrigger
        class="app-button app-button--ghost app-button--icon app-time__trigger"
        :disabled="props.disabled"
        :aria-label="model === '' ? 'Choose a time' : `Choose a time, currently ${model}`"
      >
        <AppIcon name="clock" />
      </PopoverTrigger>

      <PopoverContent
        class="app-time-picker"
        :anchor="anchor"
        side="bottom"
        align="start"
        :side-offset="6"
        :collision-padding="8"
        aria-label="Choose a time"
      >
        <div class="app-time-picker__group">
          <p class="app-time-picker__heading">
            Hour
          </p>
          <Listbox
            class="app-time-picker__column"
            aria-label="Hour"
            activation="manual"
            :deselectable="false"
            :value="shownHour"
            :controller="hourController"
            @value-change="pickHour"
          >
            <ListboxItem
              v-for="option in HOURS"
              :key="option"
              class="app-time-picker__option"
              :value="option"
            >
              {{ option }}
            </ListboxItem>
          </Listbox>
        </div>

        <div class="app-time-picker__group">
          <p class="app-time-picker__heading">
            Minute
          </p>
          <Listbox
            class="app-time-picker__column"
            aria-label="Minute"
            activation="manual"
            :deselectable="false"
            :value="shownMinute"
            :controller="minuteController"
            @value-change="pickMinute"
          >
            <ListboxItem
              v-for="option in MINUTES"
              :key="option"
              class="app-time-picker__option"
              :value="option"
              @click="pickMinute(option)"
              @keydown="activateMinuteOnKeydown(option, $event)"
            >
              {{ option }}
            </ListboxItem>
          </Listbox>
        </div>
      </PopoverContent>
    </Popover>
  </div>
</template>

<script setup lang="ts">
import {
  CalendarDay,
  CalendarGrid,
  CalendarHeading,
  CalendarNext,
  CalendarPrevious,
  CalendarWeekday,
  CalendarWeekdays,
  CalendarWeeks,
  DatePicker,
  DatePickerContent,
  DatePickerInput,
  DatePickerTrigger,
  type DatePickerValue
} from '@ui-sdk/vue/date-picker'
import { computed, nextTick, ref, useId, watch } from 'vue'
import AppIcon from '~/components/AppIcon.vue'
import AppField from '~/components/AppField.vue'
import AppTimeInput from '~/components/AppTimeInput.vue'

/**
 * The app's one date and time field (#603): a date picker at day granularity beside a time
 * control at minute granularity, joined into the stored `YYYY-MM-DDTHH:MM` Amsterdam wall clock.
 * The calendar popup cannot carry time, and one date plus one time is what the reader enters:
 * the date is typed or picked from the calendar, the time is typed.
 *
 * The model is text — `date` + `T` + `time` — so no date library is imported and no machine zone
 * can move a value into another day. A change to either half keeps the other half already set.
 * `granularity="day"` drops the time half for a day alone (the holiday list, #613); the model is
 * then the stored `YYYY-MM-DD`.
 *
 * The locale and the clock are this wrapper's decision, never props: `en-GB` puts the day first
 * and a 24-hour clock matches the `HH:MM` the store keeps. The label, the description and the
 * inline error are the field wrapper's, so a screen never composes a field part itself.
 *
 * Unreadable text is never published, so the `readable` model is how the picker's verdict
 * reaches a form that must not save over it. Empty is readable: the form's rules cover that.
 */
const props = defineProps<{
  label: string
  description?: string
  invalid?: boolean
  required?: boolean
  disabled?: boolean
  granularity?: 'day' | 'minute'
}>()

const dayOnly = computed(() => props.granularity === 'day')

/** The calendar's icon buttons, in the ghost shape every icon-only control in the shell wears. */
const iconButtonClass = 'app-button app-button--ghost app-button--icon'

const model = defineModel<string>({ required: true })

// Whether the text on screen can be read as a date; defaults to readable when unbound.
const readable = defineModel<boolean>('readable', { default: true })

// Date half only: the time segments clamp rather than hold unreadable text.
const dateInvalid = ref(false)
const inputInvalid = computed(() => dateInvalid.value)
const fieldRoot = ref<HTMLElement | null>(null)

const name = useId()
const dateId = `${name}-date`
const timeId = `${name}-time`

const date = ref<string | null>(null)
const time = ref<string | null>(null)

/** The wall clock this wrapper last published, so its own echo does not reset a half-typed pair. */
let published: string | undefined

const WALL_CLOCK = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/
const DAY = /^(\d{4}-\d{2}-\d{2})$/

function halvesOf(value: string | null | undefined) {
  if (dayOnly.value) {
    return { date: DAY.exec(value ?? '')?.[1] ?? null, time: null }
  }

  const match = WALL_CLOCK.exec(value ?? '')

  return { date: match?.[1] ?? null, time: match?.[2] ?? null }
}

watch(
  model,
  (value) => {
    if (value === published) {
      return
    }

    const halves = halvesOf(value)

    date.value = halves.date
    time.value = halves.time
    // An outside write replaces what the picker shows, invalid text included.
    dateInvalid.value = false
  },
  { immediate: true }
)

watch(inputInvalid, (invalid) => {
  readable.value = !invalid
})

function controlInvalid(control: Element | null): boolean {
  // The picker's own mark on its root: on the input itself the surrounding field also writes
  // `data-invalid` for our own verdict, which would read back as the picker's.
  return control?.hasAttribute('data-invalid') === true
}

// Re-read the picker's verdict a tick on, twice: its marking lands behind the commit event.
function syncInputValidity(): void {
  void nextTick(() => {
    readInputValidity()
    void nextTick(readInputValidity)
  })
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Enter') {
    syncInputValidity()
  }
}

function readInputValidity(): void {
  const root = fieldRoot.value

  if (root === null) {
    return
  }

  dateInvalid.value = controlInvalid(root.querySelector('[data-slot="date-picker"]'))
}

function publish() {
  let value = ''

  if (dayOnly.value) {
    value = date.value ?? ''
  } else if (date.value && time.value) {
    value = `${date.value}T${time.value}`
  }

  published = value
  model.value = value

  // The echo of this write arrives before the next tick; after it, a later external write to the
  // same text — a form reset to empty, say — has to be believed again.
  void nextTick(() => {
    if (published === value) {
      published = undefined
    }
  })
}

function onDateValue(value: DatePickerValue): void {
  // Single mode writes a string or null (a cleared input). Anything else is not this field's
  // to publish: it would read as a silent clear rather than a date.
  if (typeof value === 'string' || value === null) {
    select('date', value)
  }
}

/** The time half as the time wrapper's text model: an unset half is empty text, not null. */
const timeText = computed<string>({
  get: () => time.value ?? '',
  set: (value) => select('time', value === '' ? null : value)
})

function select(half: 'date' | 'time', value: string | null) {
  if (half === 'date') {
    date.value = value
    // A date arrived, so the date text can be read; the time half keeps its own verdict.
    dateInvalid.value = false
  } else {
    time.value = value
  }

  publish()
}
</script>

<template>
  <AppField
    :name="name"
    :label="props.label"
    :description="props.description"
    :invalid="props.invalid || inputInvalid"
    :disabled="props.disabled"
  >
    <div
      ref="fieldRoot"
      class="app-datetime"
      @focusout="syncInputValidity"
      @keydown="onKeydown"
    >
      <DatePicker
        mode="single"
        class="app-datetime__date"
        :value="date"
        locale="en-GB"
        :week-starts-on="1"
        weekday-format="short"
        fixed-weeks
        presentation="popover"
        :required="props.required"
        :disabled="props.disabled"
        @update:value="onDateValue"
      >
        <div class="relative flex items-center">
          <DatePickerInput
            :id="dateId"
            class="app-datetime__input"
          />
          <DatePickerTrigger
            :class="iconButtonClass"
            data-variant="ghost"
          >
            <AppIcon name="calendar" />
          </DatePickerTrigger>
        </div>
        <DatePickerContent
          class="app-datetime__calendar"
          side="bottom"
          align="start"
          :side-offset="6"
          :collision-padding="8"
        >
          <div class="flex items-center justify-between">
            <CalendarPrevious
              :class="iconButtonClass"
              data-variant="ghost"
              aria-label="Previous month"
            >
              <AppIcon name="chevronLeft" />
            </CalendarPrevious>
            <CalendarHeading class="app-datetime__calendar-heading" />
            <CalendarNext
              :class="iconButtonClass"
              data-variant="ghost"
              aria-label="Next month"
            >
              <AppIcon name="chevronRight" />
            </CalendarNext>
          </div>
          <CalendarGrid class="app-datetime__calendar-grid">
            <CalendarWeekdays v-slot="{ index }">
              <CalendarWeekday
                :index="index"
                class="app-datetime__calendar-weekday"
              />
            </CalendarWeekdays>
            <CalendarWeeks v-slot="{ cell }">
              <CalendarDay
                :value="cell.date"
                class="app-datetime__calendar-day"
              />
            </CalendarWeeks>
          </CalendarGrid>
        </DatePickerContent>
      </DatePicker>
      <AppTimeInput
        v-if="!dayOnly"
        :id="timeId"
        v-model="timeText"
        :name="timeId"
        class="app-datetime__time"
        :required="props.required"
        :disabled="props.disabled"
      />
    </div>
    <template
      v-if="$slots.error"
      #error
    >
      <slot name="error" />
    </template>
  </AppField>
</template>

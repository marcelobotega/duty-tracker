<script setup lang="ts">
import { computed } from 'vue'
import type { Incident } from '../../../contract/incident'
import type { OnCallPeriod } from '../../../contract/on-call-period'
import AppButton from '~/components/AppButton.vue'
import AppDateTimeField from '~/components/AppDateTimeField.vue'
import AppDialog from '~/components/AppDialog.vue'
import AppField from '~/components/AppField.vue'
import {
  useIncidentForm,
  type IncidentFormMode
} from '~/composables/useIncidentForm'
import type { IncidentChange } from '~/queries/incidents'

/**
 * The log and edit sheet (#501, #609, #613): a name and a window, both validated on the input before
 * a payload leaves. The window's two fields bind wall-clock text, so the form imports no date
 * library (`docs/design/report.md` § What the walk deletes).
 *
 * It is the incident sheet the contract names — `AppDialog` at its `compact` width — opened from
 * `Log incident`, a row's edit, and the workspace's `?incident=new` flag. The state and rules are
 * `useIncidentForm`'s; this component is the modal around them, and the section that owns the list
 * decides whether the save is a log or an update.
 *
 * The dialog is mounted when it opens, not kept mounted and reset: its values are the incident it
 * was opened for, which is what `v-if` in the section guarantees.
 */
const props = defineProps<{
  mode: IncidentFormMode
  /** The incident an edit starts from; a create has none. */
  incident?: Incident | null
  /** The period the incident belongs to, whose window bounds the dialog's inputs. */
  period: OnCallPeriod
  save: (values: IncidentChange) => Promise<void>
}>()

const emit = defineEmits<{ close: [] }>()

const isOpen = computed({
  get: () => true,
  set: (open: boolean) => {
    if (!open) {
      emit('close')
    }
  }
})

const { name, startDateTime, endDateTime, fieldErrors, readable, startError, endError, saving, submit } =
  useIncidentForm({
  incident: props.incident ?? null,
  period: props.period,
  save: props.save
})

const title = computed(() => (props.mode === 'create' ? 'Log incident' : 'Edit incident'))
const confirmLabel = computed(() =>
  props.mode === 'create' ? 'Log incident' : 'Save changes'
)
</script>

<template>
  <AppDialog
    v-model:open="isOpen"
    :title="title"
    size="compact"
    :dismissible="!saving"
  >
    <form
      class="space-y-4"
      @submit.prevent="submit"
    >
      <AppField
        label="Name"
        name="incident-name"
        :invalid="Boolean(fieldErrors.name)"
      >
        <input
          id="incident-name"
          v-model="name"
          aria-label="Name"
          placeholder="e.g. Database failover"
          :disabled="saving"
          data-test="incident-name"
        >
        <template
          v-if="fieldErrors.name"
          #error
        >
          {{ fieldErrors.name }}
        </template>
      </AppField>

      <AppDateTimeField
        v-model="startDateTime"
        v-model:readable="readable.start"
        label="Start"
        data-test="incident-start"
        required
        :invalid="Boolean(startError)"
        :disabled="saving"
      >
        <template
          v-if="startError"
          #error
        >
          {{ startError }}
        </template>
      </AppDateTimeField>

      <AppDateTimeField
        v-model="endDateTime"
        v-model:readable="readable.end"
        label="End"
        data-test="incident-end"
        required
        :invalid="Boolean(endError)"
        :disabled="saving"
      >
        <template
          v-if="endError"
          #error
        >
          {{ endError }}
        </template>
      </AppDateTimeField>
    </form>

    <template #footer>
      <AppButton
        variant="secondary"
        :disabled="saving"
        @click="emit('close')"
      >
        Cancel
      </AppButton>
      <AppButton
        variant="primary"
        :loading="saving"
        :disabled="saving"
        autofocus
        data-test="incident-save"
        @click="submit"
      >
        {{ confirmLabel }}
      </AppButton>
    </template>
  </AppDialog>
</template>

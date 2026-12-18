<script setup lang="ts">
import { ref } from 'vue'
import { OVERTIME_DAY_TYPES } from '~/contract/compensation-rate'
import AllowanceTable from '~/components/AllowanceTable.vue'
import AppAlert from '~/components/AppAlert.vue'
import AppButton from '~/components/AppButton.vue'
import AppDialog from '~/components/AppDialog.vue'
import AppField from '~/components/AppField.vue'
import AppTimeInput from '~/components/AppTimeInput.vue'
import { useAllowanceSlotForm } from '~/composables/useAllowanceSlotForm'
import { useCompensationRates } from '~/composables/useCompensationRates'
import { DAY_TYPE_LABELS, type SlotDraft } from '~/utils/compensation'

/**
 * `/settings/allowance` (#503, #612): the overtime allowance percentages, 24 slots by three day
 * types.
 *
 * A cell edits one row's percentage. A cell the table has no row for is a `+` that opens the add
 * sheet, which is also how a slot the table is missing entirely arrives; the create it sends is the
 * one operation that can hit the table's unique index. Its duplicate refusal names the day type and
 * the slot rather than a field, so the sheet prints it under the inputs instead of on one.
 *
 * A save — either kind — reconciles the cached table and marks every calculation stale
 * (`queries/compensationRates.ts`), because a percentage here prices the hours every screen shows.
 * The first read's only wait is the `Loading…` line: a save refetches the table, and a pane that
 * replaced the table would lose the cell that was being edited.
 */
const { data, pivotRows, pending, error, updateRate, addRate } = useCompensationRates()

const {
  overtimeDayType,
  timeFrom,
  timeTo,
  percentage,
  fieldErrors,
  formError,
  saving,
  fill,
  clear,
  submit
} = useAllowanceSlotForm({ save: addRate })

const sheetOpen = ref(false)

/** A missing cell names the slot it stands for; the pane's own action starts from nothing. */
function openSheet(draft?: SlotDraft): void {
  if (draft === undefined) {
    clear()
  } else {
    fill(draft)
  }

  sheetOpen.value = true
}

/** The sheet stays up on a refused slot, so its complaints are beside the inputs they name. */
async function saveSlot(): Promise<void> {
  if (await submit()) {
    sheetOpen.value = false
  }
}
</script>

<template>
  <div class="app-pane">
    <p class="app-group__hint">
      Overtime allowance percentages applied to your hours.
    </p>

    <div class="app-pane__section">
      <AppAlert
        tone="attention"
        title="Disclaimer"
        description="The table below follows the Jumbo Logistics Works Council Agreement (WCA)."
        data-test="allowance-disclaimer"
      />

      <p class="app-group__hint">
        Please refer to the
        <a
          class="app-pane__link"
          href="https://jumbosupermarkten.sharepoint.com/:b:/r/sites/HumanResources/Gedeelde%20documenten/HR%20-%20Medewerkersregelingen/Supply%20Chain/Supply%20Chain%20-%20Beloning%20en%20Sociaal%20Begeleidingsregeling/01.03%20UK%20-%20WCA%20Jumbo%20Logistics%202023-2028%20version%20P7-2025.pdf?csf=1&web=1&e=PPFMm6"
          target="_blank"
          rel="noreferrer"
        >Jumbo Logistics Works Council Agreement (WCA)</a>
        for the latest and correct compensation overview.
      </p>
    </div>

    <p
      v-if="pending && data === undefined"
      class="app-loading"
    >
      Loading…
    </p>

    <AppAlert
      v-else-if="error"
      tone="err"
      title="The allowance table could not be read"
      :description="error.message"
    />

    <template v-else>
      <div
        v-if="pivotRows.length === 0"
        class="app-empty"
        data-test="no-slots"
      >
        <p class="app-empty__title">
          The table has no allowance slots
        </p>
        <p class="app-empty__description">
          Add the first one and the grid starts here.
        </p>
        <div class="app-empty__actions">
          <AppButton
            variant="primary"
            icon="create"
            @click="openSheet()"
          >
            Add slot
          </AppButton>
        </div>
      </div>

      <AllowanceTable
        v-else
        :rows="pivotRows"
        :save="updateRate"
        :add="openSheet"
      />
    </template>

    <AppDialog
      :open="sheetOpen"
      title="Add an allowance slot"
      :dismissible="!saving"
      @update:open="(open: boolean) => { if (!open) sheetOpen = false }"
    >
      <div class="app-pane__section">
        <p class="app-group__hint">
          A slot the table has no row for. A slot that already exists is refused, because the table
          holds one row per day type and slot.
        </p>

        <fieldset
          class="app-pane__row"
          aria-label="Day type"
        >
          <AppButton
            v-for="dayType in OVERTIME_DAY_TYPES"
            :key="dayType"
            size="compact"
            :variant="overtimeDayType === dayType ? 'primary' : 'secondary'"
            :aria-pressed="overtimeDayType === dayType"
            :disabled="saving"
            :data-test="`day-type-${dayType}`"
            @click="overtimeDayType = dayType"
          >
            {{ DAY_TYPE_LABELS[dayType] }}
          </AppButton>
        </fieldset>

        <div class="app-pane__row app-pane__row--fields">
          <AppField
            class="app-pane__field"
            label="From"
            name="slot-time-from"
            :invalid="Boolean(fieldErrors.timeFrom)"
          >
            <AppTimeInput
              id="slot-time-from"
              v-model="timeFrom"
              :disabled="saving"
            />
            <template
              v-if="fieldErrors.timeFrom"
              #error
            >
              {{ fieldErrors.timeFrom }}
            </template>
          </AppField>

          <AppField
            class="app-pane__field"
            label="To"
            name="slot-time-to"
            :invalid="Boolean(fieldErrors.timeTo)"
          >
            <AppTimeInput
              id="slot-time-to"
              v-model="timeTo"
              :disabled="saving"
            />
            <template
              v-if="fieldErrors.timeTo"
              #error
            >
              {{ fieldErrors.timeTo }}
            </template>
          </AppField>

          <AppField
            class="app-pane__field"
            label="Percentage"
            name="slot-percentage"
            :invalid="Boolean(fieldErrors.percentage)"
          >
            <input
              id="slot-percentage"
              v-model="percentage"
              aria-label="Percentage"
              inputmode="decimal"
              placeholder="50"
              :disabled="saving"
            >
            <template
              v-if="fieldErrors.percentage"
              #error
            >
              {{ fieldErrors.percentage }}
            </template>
          </AppField>
        </div>

        <p
          v-if="formError !== null"
          class="app-pane__error"
          data-test="slot-error"
        >
          {{ formError }}
        </p>
      </div>

      <template #footer>
        <AppButton
          :disabled="saving"
          @click="sheetOpen = false"
        >
          Cancel
        </AppButton>
        <AppButton
          variant="primary"
          icon="create"
          :loading="saving"
          data-test="add-slot"
          @click="saveSlot"
        >
          Add slot
        </AppButton>
      </template>
    </AppDialog>
  </div>
</template>

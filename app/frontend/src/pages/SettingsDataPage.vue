<script setup lang="ts">
import { computed, ref } from 'vue'
import AppAlert from '~/components/AppAlert.vue'
import AppButton from '~/components/AppButton.vue'
import AppDialog from '~/components/AppDialog.vue'
import AppSegmentedControl from '~/components/AppSegmentedControl.vue'
import { useSetup } from '~/composables/useSetup'
import { useUpdateLine } from '~/composables/useUpdateLine'

/**
 * `/settings/data` (#504, #612): the version, the update line, and the one way back to a first run.
 *
 * The update line is the state vocabulary's: `Version 1.3.0` and `Check for updates`, becoming
 * `1.4.0 is ready` with `Restart to update` while a build is staged — the installed version is not
 * the latest one, whatever the source list's dismissal says — and a failure as `Could not check for
 * updates.` with `Try again`. The staged version comes from `update:status`, so a build staged
 * before this pane opened is still named here. Above the line sits the automatic-updates switch:
 * off stops the background checks and the install on quit, and this pane then offers no check —
 * a build already staged keeps its restart either way.
 *
 * The reset empties the store to its seed — periods, holidays, incidents, profile edits and the
 * record of the first run — in one write, so it asks for a confirmation that names all of it. It is
 * also the path a suite walks to prove the wizard without deleting the database file.
 */
const {
  version,
  staged,
  enabled,
  checked,
  checking,
  restarting,
  error: statusError,
  check,
  restart,
  setEnabled
} = useUpdateLine()

const AUTOMATIC_UPDATES = [
  { value: 'on', label: 'On' },
  { value: 'off', label: 'Off' }
]

function chooseAutomaticUpdates(value: string): void {
  void setEnabled(value === 'on')
}
const { reset, resetting } = useSetup()

const confirming = ref(false)

/** The dialog's own open state, so a dismissal (backdrop, Escape) is the same close as the button. */
const isConfirming = computed({
  get: () => confirming.value,
  set: (open: boolean) => {
    if (!open) {
      confirming.value = false
    }
  }
})

function askToReset(): void {
  confirming.value = true
}

function cancelReset(): void {
  confirming.value = false
}

async function confirmReset(): Promise<void> {
  try {
    await reset()

    confirming.value = false
  } catch {
    // The mutation toasted it and the confirmation stays open, so the button can be pressed again.
  }
}
</script>

<template>
  <div class="app-pane">
    <section class="app-pane__section">
      <h2 class="app-group__heading">
        Updates
      </h2>

      <div class="app-settings-group">
        <div class="app-settings-row">
          <div class="app-settings-row__copy">
            <p class="app-settings-row__label">
              Update automatically
            </p>
            <p class="app-settings-row__description">
              New versions download in the background and install when you quit.
            </p>
          </div>

          <div class="app-settings-row__control app-settings-row__control--wide">
            <AppSegmentedControl
              :items="AUTOMATIC_UPDATES"
              :value="enabled ? 'on' : 'off'"
              label="Update automatically"
              data-test="automatic-updates"
              @change="chooseAutomaticUpdates"
            />
          </div>
        </div>

        <div class="app-settings-row">
          <div class="app-settings-row__copy">
            <p class="app-settings-row__label">
              App version
            </p>
            <p
              v-if="version !== null"
              class="app-settings-row__description"
              data-test="update-version"
            >
              Version {{ version }}
            </p>
            <p class="app-settings-row__description">
              Check for a signed update, or restart into one that is already downloaded.
            </p>
            <p
              v-if="staged !== null"
              class="app-update-line"
              data-test="update-staged"
            >
              {{ staged }} is ready
            </p>
            <p
              v-else-if="checked?.kind === 'up-to-date'"
              class="app-update-line"
              data-test="update-latest"
            >
              {{ checked.version }} is the latest version
            </p>
            <p
              v-if="!enabled"
              class="app-update-line"
              data-test="update-off"
            >
              Automatic updates are off
            </p>
          </div>

          <div class="app-settings-row__control app-settings-row__control--wide">
            <AppButton
              v-if="staged !== null"
              icon="update"
              variant="primary"
              :loading="restarting"
              :disabled="restarting"
              data-test="update-restart"
              @click="restart"
            >
              {{ restarting ? 'Restarting…' : 'Restart to update' }}
            </AppButton>
            <AppButton
              v-else-if="enabled && checked?.kind !== 'failed'"
              icon="refresh"
              :loading="checking"
              :disabled="checking"
              data-test="check-updates"
              @click="check"
            >
              Check for updates
            </AppButton>
          </div>
        </div>
      </div>

      <AppAlert
        v-if="statusError !== null"
        tone="err"
        title="The version could not be read"
        :description="statusError.message"
      />

      <AppAlert
        v-else-if="checked?.kind === 'failed'"
        tone="err"
        title="Could not check for updates."
        :description="checked.message"
        data-test="update-error"
      >
        <template #actions>
          <AppButton
            icon="refresh"
            data-test="update-retry"
            @click="check"
          >
            Try again
          </AppButton>
        </template>
      </AppAlert>
    </section>

    <section class="app-pane__section">
      <h2 class="app-group__heading">
        Start over
      </h2>

      <div class="app-settings-group">
        <div class="app-settings-row">
          <div class="app-settings-row__copy">
            <p class="app-settings-row__label">
              Reset this app
            </p>
            <p class="app-settings-row__description">
              Resets the app to the state of a fresh install: the shipped profile and rate table, no
              on-call periods, holidays or incidents, and the first-run setup offered again. There is no
              undo, and this build cannot export your data yet, so reset only what you are willing to
              lose.
            </p>
          </div>

          <div class="app-settings-row__control app-settings-row__control--wide">
            <AppButton
              variant="destructive"
              data-test="ask-reset"
              @click="askToReset"
            >
              Reset this app…
            </AppButton>
          </div>
        </div>
      </div>
    </section>

    <AppDialog
      v-model:open="isConfirming"
      title="Reset this app?"
      :dismissible="!resetting"
    >
      <p>
        This deletes every on-call period, holiday and incident, every change to the profile and the
        rate table, and reopens the first-run setup. It cannot be undone.
      </p>

      <template #footer>
        <AppButton
          :disabled="resetting"
          @click="cancelReset"
        >
          Cancel
        </AppButton>
        <AppButton
          variant="destructive"
          data-test="confirm-reset"
          :loading="resetting"
          @click="confirmReset"
        >
          Delete everything and start over
        </AppButton>
      </template>
    </AppDialog>
  </div>
</template>

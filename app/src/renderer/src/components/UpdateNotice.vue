<script setup lang="ts">
import {
  Toast,
  ToastAction,
  ToastClose,
  ToastDescription,
  ToastRegion,
  ToastTitle,
  createToaster
} from '@ui-sdk/vue/toast'
import { onUnmounted, watch } from 'vue'
import AppIcon from '~/components/AppIcon.vue'

/**
 * Prototype: the staged-update notice (#608) on ui-sdk's Toast — its own queue at the top end,
 * below the title-bar band. Persistent (`Infinity`): it stays until Restart or Dismiss, and
 * either dismissal is session-only, exactly as the hand-rolled notice behaved. The subscription
 * lives in `App.vue`, above the first-run gate, so an update staged while the wizard is up is
 * not lost; the `version` prop is the queue's input.
 */
const props = withDefaults(defineProps<{ version: string | null; restarting?: boolean }>(), {
  restarting: false
})

const emit = defineEmits<{ restart: []; dismiss: [] }>()

const queue = createToaster()
const UPDATE_ID = 'update'

watch(
  () => props.version,
  (version) => {
    if (version === null) {
      queue.dismiss(UPDATE_ID)
      return
    }

    queue(`Updated to v${version}`, {
      id: UPDATE_ID,
      description: 'Restart to apply.',
      duration: Infinity,
      action: { label: 'Restart', onAction: () => emit('restart') },
      cancel: { label: 'Dismiss', onCancel: () => emit('dismiss') },
      onDismiss: () => emit('dismiss')
    })
  },
  { immediate: true }
)

onUnmounted(() => queue.dismiss())
</script>

<template>
  <ToastRegion
    class="app-toast-region app-update-toast-region"
    :toaster="queue"
    side="top"
    align="end"
    aria-label="Notifications"
  >
    <template #default="{ toast: item }">
      <Toast
        class="app-toast app-update-toast"
        data-test="update-notice"
      >
        <AppIcon name="update" />
        <div class="app-toast__body">
          <ToastTitle class="app-toast__title" />
          <ToastDescription class="app-toast__description" />
        </div>
        <ToastClose
          v-if="item.cancel"
          class="app-button app-button--ghost app-button--compact app-toast__dismiss"
          :action="item.cancel.onCancel"
          data-test="update-dismiss"
        >
          {{ item.cancel.label }}
        </ToastClose>
        <ToastAction
          v-if="item.action"
          class="app-button app-button--primary app-button--compact"
          data-variant="solid"
          :dismiss="false"
          :disabled="restarting"
          data-test="update-restart"
        >
          {{ restarting ? 'Restarting…' : item.action.label }}
        </ToastAction>
      </Toast>
    </template>
  </ToastRegion>
</template>

<script setup lang="ts">
import {
  Toast,
  ToastClose,
  ToastDescription,
  ToastRegion as Region,
  ToastTitle
} from '@ui-sdk/vue/toast'
import { toast as windowToaster, type Toaster } from '~/toast'

/**
 * The state vocabulary's one loud surface (#605). The two lifetimes and their copy are `toast.ts`'s;
 * this component owns only what each one looks like: a title, an optional description, and the
 * failure's `Dismiss`.
 */
withDefaults(defineProps<{ toaster?: Toaster }>(), {
  toaster: () => windowToaster
})
</script>

<template>
  <Region
    class="app-toast-region"
    :toaster="toaster.queue"
    aria-label="Notifications"
  >
    <template #default="{ toast: item }">
      <Toast class="app-toast">
        <div class="app-toast__body">
          <ToastTitle class="app-toast__title" />
          <ToastDescription class="app-toast__description" />
        </div>
        <ToastClose
          v-if="item.cancel"
          class="app-button app-button--ghost app-button--compact app-toast__dismiss"
          :action="item.cancel.onCancel"
        >
          {{ item.cancel.label }}
        </ToastClose>
      </Toast>
    </template>
  </Region>
</template>

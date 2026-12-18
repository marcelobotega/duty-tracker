<script setup lang="ts">
import { Dialog, DialogBackdrop, DialogContent, DialogTitle } from '@ui-sdk/vue/dialog'

/**
 * The app's one sheet (#602), built on the `dialog` parts. It owns the surface and the title; the
 * caller owns the body, the footer's actions and the words — there is no close button here.
 *
 * The native behaviours are the part's, not the wrapper's: the focus trap, the inert background,
 * Escape, the backdrop and focus return. Two of them need a caller's hand, so the contract names it:
 * `dismissible` is what a pending destructive confirmation turns off, and the primary control takes
 * focus by carrying `autofocus`, the attribute the part tries before the first focusable.
 *
 * The geometry is a name, never a width: `large` is the period sheet, `default` the ordinary
 * sheets and `compact` the incident sheet. The classes in `assets/css/app.css` are the only
 * place those exist.
 */
const open = defineModel<boolean>('open', { required: true })

withDefaults(
  defineProps<{
    title: string
    dismissible?: boolean
    size?: 'default' | 'compact' | 'large'
  }>(),
  {
    dismissible: true,
    size: 'default'
  }
)
</script>

<template>
  <Dialog
    v-model:open="open"
    :dismissible="dismissible"
  >
    <DialogBackdrop class="app-dialog__backdrop" />
    <DialogContent
      class="app-dialog"
      :data-size="size"
    >
      <DialogTitle class="app-dialog__title">
        {{ title }}
      </DialogTitle>
      <div class="app-dialog__body">
        <slot />
      </div>
      <footer
        v-if="$slots.footer"
        class="app-dialog__footer"
      >
        <slot name="footer" />
      </footer>
    </DialogContent>
  </Dialog>
</template>

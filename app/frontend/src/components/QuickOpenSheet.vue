<script setup lang="ts">
import AppDialog from '~/components/AppDialog.vue'
import QuickOpenList from '~/components/QuickOpenList.vue'
import { useQuickOpen } from '~/composables/useQuickOpen'

/**
 * Quick Open (#614): `⌘K` sends the `quick-open` command and this is the palette it opens, over the
 * periods and the four Settings panes. It is a command, not a destination: it earns no source-list
 * row and no route of its own.
 *
 * The surface is mounted once, in the shell, and its body only while it is open — the period read
 * belongs to the palette's own session, not to a window that never presses the shortcut.
 */
const { open } = useQuickOpen()
</script>

<template>
  <AppDialog
    v-model:open="open"
    title="Quick open"
    size="compact"
  >
    <QuickOpenList v-if="open" />
  </AppDialog>
</template>

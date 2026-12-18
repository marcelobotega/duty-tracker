<script setup lang="ts">
import { computed } from 'vue'
import AppBadge from '~/components/AppBadge.vue'
import AppIcon from '~/components/AppIcon.vue'
import { statusLabel, type PeriodStatus } from '~/utils/dates'
import type { Tone } from '~/types/tone'

/**
 * The three states a period can be in (#500): a word and a glyph, never colour alone. Active is the
 * one severity the badge carries; scheduled and ended are the neutral default, because neither is a
 * warning (`docs/design/states.md`).
 */
const props = defineProps<{ status: PeriodStatus }>()

const tone = computed<Tone>(() => (props.status === 'active' ? 'ok' : 'neutral'))

const icon = computed(() => {
  switch (props.status) {
    case 'active':
      return 'periodActive' as const
    case 'scheduled':
      return 'periodScheduled' as const
    default:
      return 'periodEnded' as const
  }
})
</script>

<template>
  <AppBadge :tone="tone">
    <AppIcon :name="icon" />
    {{ statusLabel(status) }}
  </AppBadge>
</template>

<script setup lang="ts">
import { computed, useAttrs } from 'vue'
import { Tooltip, TooltipContent, TooltipTrigger } from '@ui-sdk/vue/tooltip'

defineOptions({ inheritAttrs: false })

const attrs = useAttrs()
const triggerAttrs = computed(() => {
  const copy = { ...attrs }
  delete copy.onClick

  return copy
})

const emit = defineEmits<{ click: [event: MouseEvent] }>()

withDefaults(
  defineProps<{
    label: string
    delay?: number
    disabled?: boolean
    side?: 'top' | 'bottom' | 'left' | 'right'
  }>(),
  { delay: 1000, disabled: false, side: 'bottom' }
)
</script>

<template>
  <Tooltip
    :delay="delay"
    :disabled="disabled"
  >
    <TooltipTrigger
      v-bind="triggerAttrs"
      @click="emit('click', $event)"
    >
      <slot />
    </TooltipTrigger>
    <TooltipContent
      class="app-tooltip"
      :side="side"
      align="start"
      :side-offset="6"
    >
      {{ label }}
    </TooltipContent>
  </Tooltip>
</template>

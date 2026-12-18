<script setup lang="ts">
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem
} from '@ui-sdk/vue/segmented-control'

/**
 * One control with a few choices (#610), from the `segmented-control` part. It is a radio group
 * with one tab stop, not a row of links, so a screen's navigation and a screen's mode are the same
 * interaction (`docs/design/accessibility.md`).
 *
 * The wrapper owns the track, the item height and the indicator; the caller owns the choices and
 * what a choice means. `docs/design/wrappers.md` § `AppSegmentedControl`.
 */
const props = defineProps<{
  items: readonly { value: string, label: string }[]
  value: string
  label: string
}>()

const emit = defineEmits<{ change: [value: string] }>()

function onChange(value: string | null): void {
  if (value === null || value === props.value) {
    return
  }

  emit('change', value)
}
</script>

<template>
  <SegmentedControl
    class="app-segments"
    :aria-label="label"
    :value="value"
    @value-change="onChange"
  >
    <SegmentedControlIndicator />
    <SegmentedControlItem
      v-for="item in items"
      :key="item.value"
      :value="item.value"
    >
      {{ item.label }}
    </SegmentedControlItem>
  </SegmentedControl>
</template>

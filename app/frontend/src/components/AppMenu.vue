<script setup lang="ts">
import { ref } from 'vue'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@ui-sdk/vue/menu'
import AppIcon from '~/components/AppIcon.vue'
import type { IconName } from '~/icons'

/**
 * The row's own menu (#611), from the `menu` parts: one compact `…` control that opens a list of
 * actions, so a ledger row offers `Open`, `Edit…` and `Delete…` without three controls in its 44 px
 * column.
 *
 * It owns the trigger's look, the popup's surface and the item rhythm; the caller owns the choices
 * and what choosing one means. Focus, arrow keys, typeahead, `Escape` and dismissal are the part's,
 * as `docs/design/accessibility.md` requires. The trigger is icon-only, so `label` is its
 * accessible name.
 */
withDefaults(
  defineProps<{
    /** The trigger's accessible name, because it shows only a glyph. */
    label: string
    items: readonly { value: string, label: string, destructive?: boolean }[]
    icon?: IconName
  }>(),
  { icon: 'more' }
)

const emit = defineEmits<{ action: [value: string] }>()

const open = ref(false)
</script>

<template>
  <Menu
    @action="(value: string) => emit('action', value)"
    @open-change="(value: boolean) => (open = value)"
  >
    <MenuTrigger
      class="app-button app-button--ghost app-button--compact app-button--icon app-menu__trigger"
      :class="{ 'app-menu__trigger--open': open }"
      :aria-label="label"
    >
      <AppIcon :name="icon" />
    </MenuTrigger>
    <MenuContent class="app-menu">
      <MenuItem
        v-for="item in items"
        :key="item.value"
        :value="item.value"
        class="app-menu__item"
        :class="{ 'app-menu__item--destructive': item.destructive }"
      >
        {{ item.label }}
      </MenuItem>
    </MenuContent>
  </Menu>
</template>

<script setup lang="ts">
import { Field, FieldDescription, FieldError, FieldLabel } from '@ui-sdk/vue/field'
import { cloneVNode, defineComponent, useSlots, type VNode } from 'vue'

/**
 * The app's one labelled control (#601), from the `field` parts. It owns the label, the optional
 * description and the inline error, so a screen never composes a `FieldError` itself or invents a
 * message style. The control is the default slot; the message is `#error`.
 *
 * `name` is the control's `id` under the design contract, so the wrapper puts it there; the field
 * wires the label's `for`, the submitted name, the description and the error's `aria-describedby`,
 * `invalid` marks the control `aria-invalid`, and `disabled` keeps a write in flight from being
 * edited.
 */
const props = defineProps<{
  label: string
  description?: string
  name: string
  invalid?: boolean
  disabled?: boolean
}>()

const slots = useSlots()

// The part's label points at whatever control the field adopts. The contract says the wrapper's
// `name` is that control's id, so the slotted node is cloned with it before the field sees it.
const CONTROL_TAGS = new Set(['input', 'textarea', 'select'])

/**
 * The node the id belongs on: the control itself, or — when a caller wraps the control to dress it
 * (a currency prefix, say) — the first control inside a plain element wrapper. A component node
 * (a composite field with controls of its own) is never reached into: its own internals keep
 * whatever ids they were given, exactly as before.
 */
function withId(node: VNode): VNode {
  if (typeof node.type === 'string' && CONTROL_TAGS.has(node.type)) {
    return cloneVNode(node, { id: props.name })
  }

  if (typeof node.type === 'string' && Array.isArray(node.children)) {
    const siblings = node.children as VNode[]
    const children = siblings.map((child) => withId(child))
    const changed = children.filter((child, index) => child !== siblings[index]).length

    // Exactly one control inside a plain wrapper (a currency prefix around its input): the id
    // belongs there. Two or more (the date/time pair) keep the wrapper's own id, as before.
    if (changed === 1) {
      const clone = cloneVNode(node)
      clone.children = children

      return clone
    }

    return node
  }

  if (typeof node.type === 'string') {
    return node
  }

  // A component control (the ui-sdk input, a composite field): the id rides its props/attrs
  // to the element it renders, exactly as the unwrapped clone did.
  return cloneVNode(node, { id: props.name })
}

const Control = defineComponent({
  name: 'AppFieldControl',
  setup() {
    return () =>
      (slots.default?.() ?? []).map((node) => {
        const mapped = withId(node)

        return mapped === node ? cloneVNode(node, { id: props.name }) : mapped
      })
  }
})
</script>

<template>
  <Field
    class="app-field"
    :name="name"
    :invalid="invalid ? true : undefined"
    :disabled="disabled ? true : undefined"
  >
    <FieldLabel class="app-field__label">
      {{ label }}
    </FieldLabel>
    <Control />
    <FieldDescription
      v-if="description"
      class="app-field__description"
    >
      {{ description }}
    </FieldDescription>
    <FieldError
      v-if="$slots.error"
      class="app-field__error"
    >
      <slot name="error" />
    </FieldError>
  </Field>
</template>

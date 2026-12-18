<script setup lang="ts">
import AppAlert from '~/components/AppAlert.vue'
import FreshSetupForm from '~/components/FreshSetupForm.vue'
import { useProfile } from '~/composables/useProfile'

/**
 * The fresh-setup step's read (#504): the profile the form starts from, with its three states. The form
 * is mounted only once the profile has answered, so its values are the stored row — and if the read
 * fails there is nothing to set up from, so the refusal is shown instead of an empty form.
 *
 * The wait is a line of text, not a spinner: there is no spinner anywhere in this app (#582).
 */
const emit = defineEmits<{ saved: [], back: [] }>()

const { profile, pending, error, save } = useProfile()
</script>

<template>
  <div>
    <p
      v-if="pending && profile === undefined"
      class="app-loading"
    >
      Loading…
    </p>

    <AppAlert
      v-else-if="error !== null && profile === undefined"
      tone="err"
      title="Your profile could not be read"
      :description="error.message"
    />

    <FreshSetupForm
      v-if="profile"
      :profile="profile"
      :save="save"
      @saved="emit('saved')"
      @back="emit('back')"
    />
  </div>
</template>

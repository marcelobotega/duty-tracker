import { PiniaColada } from '@pinia/colada'
import { createPinia } from 'pinia'
import type { Plugin } from 'vue'

/**
 * The plugins a renderer test mounts with: Pinia (state) and Pinia Colada (the query cache the
 * composables use). A test that forgets one fails the way the app would, not in a way only the test
 * can see.
 */
export function appPlugins(extra: Plugin[] = []): Plugin[] {
  return [createPinia(), PiniaColada, ...extra]
}

import { Events } from '@wailsio/runtime'
import { AppUpdate } from '../../bindings/events/index.js'
import type { UpdateStatus } from '~/contract/updates'

export type UpdateListener = (status: UpdateStatus) => void

export function subscribeUpdates(listener: UpdateListener): () => void {
  return Events.On(AppUpdate, (event) => {
    listener(event.data)
  })
}

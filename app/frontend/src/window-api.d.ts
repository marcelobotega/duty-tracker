import type { DutyTrackerBridge } from '~/contract/bridge'

declare global {
  interface Window {
    /**
     * What the preload exposes (`src/preload/index.ts`). The renderer has no other route to the
     * main process: no Node, no Electron, no generic invoke.
     */
    readonly api: DutyTrackerBridge
  }
}

export {}

import type { WailsBridge } from '~/bridge'

declare global {
  interface Window {
    /**
     * The renderer bridge installed by `~/bridge` over the generated Wails bindings. The renderer
     * has no other route to Go: no Node, no generic invoke.
     */
    readonly api: WailsBridge
  }
}

export {}

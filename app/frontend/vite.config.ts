import { resolve } from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import vue from '@vitejs/plugin-vue'
import wails from '@wailsio/runtime/plugins/vite'
import { defineConfig } from 'vite'

const sourceRoot = resolve(import.meta.dirname, 'src')

export default defineConfig({
  root: import.meta.dirname,
  resolve: {
    // One alias for the frontend's source, and the spelling every import uses:
    // `~/queries/...`, `~/composables/...`, `~/components/...`. There is deliberately no second
    // name for the same root; two aliases are how imports drift apart.
    alias: {
      '~': sourceRoot
    }
  },
  plugins: [
    vue(),
    // Tailwind's own Vite plugin compiles `@import "tailwindcss"` in `main.css`; the renderer
    // carries no component resolver and no auto-imports, so nothing else has to scan the tree.
    tailwindcss(),
    // Wires the generated event typings into @wailsio/runtime; the build fails if bindings are
    // missing, and the generated AppCommand constant keeps `Events.On` typed.
    wails('./bindings')
  ],
  build: {
    outDir: resolve(import.meta.dirname, 'dist'),
    emptyOutDir: true,
    // The renderer is embedded in the app binary and loaded over wails:// from disk, so the
    // 500 kB network-oriented advisory is raised instead of code-splitting the single bundle.
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      input: resolve(import.meta.dirname, 'index.html')
    }
  },
  server: {
    // Pinned to the Wails dev port: the page is loaded over wails://localhost:5173, so the HMR
    // client cannot infer the dev server from `location` and both sides agree on one address.
    // Wails' asset server rejects WebSocket upgrades, so HMR connects straight to Vite.
    port: 5173,
    strictPort: true,
    hmr: { protocol: 'ws', host: 'localhost', port: 5173 }
  }
})

import { resolve } from 'node:path'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'electron-vite'

const sourceRoot = resolve(__dirname, 'src')

export default defineConfig({
  main: {
    resolve: {
      alias: {
        '~': sourceRoot
      }
    }
  },
  preload: {
    resolve: {
      alias: {
        '~': sourceRoot
      }
    }
  },
  renderer: {
    root: resolve(__dirname),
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
      tailwindcss()
    ],
    build: {
      rollupOptions: {
        input: resolve(__dirname, 'index.html')
      }
    },
    server: {
      // Fixed port: the renderer is loaded over `app://`, so the HMR client cannot infer the dev
      // server from `location` and both sides have to agree on one address.
      port: 5173,
      strictPort: true,
      hmr: { protocol: 'ws', host: 'localhost', port: 5173 }
    }
  }
})

import '~/assets/css/main.css'
import { PiniaColada } from '@pinia/colada'
import { createPinia } from 'pinia'
import { createApp } from 'vue'
import App from '~/App.vue'
import { readColorScheme } from '~/color-scheme'
import { createAppRouter } from '~/router'

async function bootstrap(): Promise<void> {
  // The Wails shell has no preload: install the generated-bindings adapter before Vue mounts so
  // every query and command subscription resolves through it. The Electron preload still exposes
  // its own window.api until the switch PR removes it (#770).
  if (!('api' in window)) {
    const { installBridge } = await import('~/bridge')
    installBridge()
  }

  const app = createApp(App)

  app.use(createPinia())
  app.use(PiniaColada)
  app.use(createAppRouter())
  app.mount('#app')

  void readColorScheme().catch((error: unknown) => {
    console.error('[theme] the appearance preference could not be read', error)
  })
}

void bootstrap()

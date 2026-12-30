import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'
import pwa from './pwa/plugin.js'
import { appInfo } from './build/changes.js'

// The version and the latest changes, for the About screen
const about = {
  name: 'hike-planner-about',
  config: (config) => ({ define: { __APP_INFO__: JSON.stringify(appInfo(config.base ?? '/')) } }),
}

export default defineConfig({
  base: '/hike-planner/',
  plugins: [react(), tailwindcss(), pwa(), about],
})

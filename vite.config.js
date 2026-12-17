import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  base: '/gpx-trail-analyzer/',
  plugins: [react(), tailwindcss()],
})

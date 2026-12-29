import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: { host: '127.0.0.1' },
  // The turntable is its own file and is loaded after the page. three.js alone is about 700 kB.
  build: { chunkSizeWarningLimit: 900 },
})

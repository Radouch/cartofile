import { fileURLToPath, URL } from 'node:url'

import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vitest/config'

/** Host pages link to these entries across releases. */
const embedEntry = 'cartofile'
const apiEntry = 'cartofile-api'

export default defineConfig({
  // Relative asset URLs let the built site run from any folder, such as a GitHub Pages project path.
  base: './',
  plugins: [vue()],
  optimizeDeps: {
    exclude: ['maplibre-gl'],
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  build: {
    rollupOptions: {
      // Keep createMap as a named export in the production build.
      preserveEntrySignatures: 'exports-only',
      input: {
        [embedEntry]: fileURLToPath(new URL('./src/cartofile.ts', import.meta.url)),
        [apiEntry]: fileURLToPath(new URL('./src/cartofile-api.ts', import.meta.url)),
        index: fileURLToPath(new URL('./index.html', import.meta.url)),
        embedded: fileURLToPath(new URL('./embedded.html', import.meta.url)),
        editing: fileURLToPath(new URL('./editing.html', import.meta.url)),
      },
      output: {
        entryFileNames: (chunk) =>
          chunk.name === embedEntry || chunk.name === apiEntry
            ? 'assets/[name].js'
            : 'assets/[name]-[hash].js',
        assetFileNames: (asset) =>
          asset.names.includes(`${embedEntry}.css`)
            ? `assets/${embedEntry}.css`
            : 'assets/[name]-[hash][extname]',
      },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./tests/setup.ts'],
  },
})

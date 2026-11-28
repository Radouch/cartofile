import { fileURLToPath, URL } from 'node:url'

import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vitest/config'

/** The embeddable entry keeps a stable file name, so other pages can link to it across releases. */
const embedEntry = 'cartofile'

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
      // editing.html is an experimental demo that runs only with `npm run dev`.
      input: {
        [embedEntry]: fileURLToPath(new URL('./src/cartofile.ts', import.meta.url)),
        index: fileURLToPath(new URL('./index.html', import.meta.url)),
        embedded: fileURLToPath(new URL('./embedded.html', import.meta.url)),
      },
      output: {
        entryFileNames: (chunk) =>
          chunk.name === embedEntry ? `assets/${embedEntry}.js` : 'assets/[name]-[hash].js',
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

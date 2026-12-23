import { readFileSync } from 'node:fs'
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'orbit-credits',
      apply: 'build',
      generateBundle() {
        for (const document of ['LICENSE', 'NOTICE']) {
          this.emitFile({
            type: 'asset',
            fileName: `licenses/orbit-${document.toLowerCase()}.txt`,
            source: readFileSync(new URL(`./${document}`, import.meta.url)),
          })
        }
      },
    },
  ],
  envDir: false,
  build: {
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          chart: ['lightweight-charts'],
          // The indicator math is independent of the shell and stays cacheable
          // when a menu, strategy example or layout changes.
          studies: ['./src/charts/indicators.ts'],
          react: ['react', 'react-dom', '@tanstack/react-query'],
        },
      },
    },
  },
  test: { include: ['tests/**/*.test.{ts,tsx}'], restoreMocks: true, clearMocks: true },
})

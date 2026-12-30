import { resolve } from 'node:path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
  },
  renderer: {
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'snapmind-renderer-policy',
        apply: 'build',
        transformIndexHtml() {
          return [
            {
              tag: 'meta',
              attrs: {
                'http-equiv': 'Content-Security-Policy',
                content:
                  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src http://127.0.0.1:3789; object-src 'none'; base-uri 'none'",
              },
              injectTo: 'head-prepend' as const,
            },
          ]
        },
      },
    ],
    build: {
      rollupOptions: {
        input: {
          main: resolve(process.cwd(), 'src/renderer/index.html'),
          overlay: resolve(process.cwd(), 'src/renderer/overlay.html'),
          pin: resolve(process.cwd(), 'src/renderer/pin.html'),
          assistant: resolve(process.cwd(), 'src/renderer/assistant.html'),
        },
      },
    },
  },
})

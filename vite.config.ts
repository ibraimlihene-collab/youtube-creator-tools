import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { knowledgeBrainPreview } from './scripts/knowledge-brain-vite.mjs'
import { privateSitePreview } from './scripts/private-site-vite.mjs'

export default defineConfig({
  plugins: [privateSitePreview(), knowledgeBrainPreview(), react(), tailwindcss()],
  server: {
    proxy: {
      '/api': {
        target: 'http://localhost:8888',
        changeOrigin: true,
      },
      '/.netlify/functions': {
        target: 'http://localhost:8888',
        changeOrigin: true,
      },
    },
  },
})

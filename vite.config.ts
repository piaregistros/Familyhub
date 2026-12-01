import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// En desarrollo, /api va al backend FastAPI (uvicorn en el puerto 8080).
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: {
      '/api': { target: process.env.FAMILYHUB_API ?? 'http://127.0.0.1:8080', changeOrigin: false },
    },
  },
})

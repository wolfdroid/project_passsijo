import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { loadEnv } from 'vite'
import { defineConfig } from 'vitest/config'
import mswWorkerPlugin from './tools/mswWorkerPlugin.js'

// Development-only proxy so the browser can call relative `/api/v1/...` paths.
// Default target is the local backend port from project_passsijo/backend/.env.example (PORT=3000).
// Override with VITE_DEV_PROXY_TARGET in .env.local. This is not a production proxy.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  const proxyTarget = env.VITE_DEV_PROXY_TARGET || 'http://localhost:3000'

  return {
    plugins: [react(), tailwindcss(), mswWorkerPlugin()],
    // Nothing is printed in the console of a build, by our code or by a library. The dev server keeps its messages.
    build: { rolldownOptions: { output: { minify: { compress: { dropConsole: true } } } } },
    server: {
      port: 5173,
      strictPort: true,
      proxy: {
        '/api': { target: proxyTarget, changeOrigin: true },
      },
    },
    test: {
      environment: 'jsdom',
      setupFiles: ['./src/test/setup.js'],
    },
  }
})

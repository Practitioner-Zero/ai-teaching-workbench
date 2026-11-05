import { createServer } from 'vite'
import { fileURLToPath } from 'node:url'

// Frontend-only test server. No proxy to the application backend.
const server = await createServer({
  configFile: false,
  root: fileURLToPath(new URL('..', import.meta.url)),
  esbuild: { jsx: 'automatic' },
  optimizeDeps: {
    noDiscovery: true,
    include: ['react', 'react/jsx-runtime', 'react/jsx-dev-runtime', 'react-dom/client', 'react-router-dom', '@tanstack/react-query', 'ai', '@ai-sdk/react', '@radix-ui/react-select', '@radix-ui/react-popover', 'react-day-picker', 'react-day-picker/locale'],
  },
  server: { host: '127.0.0.1', port: 5179, strictPort: true },
})
await server.listen()
server.printUrls()

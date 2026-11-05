import { createServer } from 'vite'
import { fileURLToPath } from 'node:url'

// Isolated live-check entry: use the existing trusted dev origin upstream.
// This does not widen backend CORS or expose an external listener.
const server = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)),
  server: {
    host: '127.0.0.1', port: 5179, strictPort: true,
    proxy: {
      '/api/agent': { target: 'http://127.0.0.1:18081', changeOrigin: true, headers: { origin: 'http://localhost:5173' } },
      '/api': { target: 'http://127.0.0.1:18080', changeOrigin: true, headers: { origin: 'http://localhost:5173' } },
    },
  },
})
await server.listen()
server.printUrls()

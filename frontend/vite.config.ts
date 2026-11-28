import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const apiProxy = {
  '/api/agent': { target: 'http://127.0.0.1:18081', changeOrigin: true, headers: { origin: 'http://localhost:5173' } },
  '/api': { target: 'http://127.0.0.1:18080', changeOrigin: true, headers: { origin: 'http://localhost:5173' } },
}

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // 开发联调时允许同一局域网内的手机访问；生产环境由反向代理提供 HTTPS。
    host: '0.0.0.0',
    proxy: apiProxy,
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
    // Quick Tunnel 每次生成随机域名；隧道本身只指向本机预览端口。
    allowedHosts: true,
    proxy: apiProxy,
  },
  build: { target: 'es2020' },
})

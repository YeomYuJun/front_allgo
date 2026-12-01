import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

const SANDBOX_CSP = [
  'sandbox allow-scripts',
  "default-src 'none'",
  "script-src 'unsafe-inline' 'unsafe-eval' blob:",
  'worker-src blob:',
  "connect-src 'none'",
  'frame-ancestors http://localhost:* http://127.0.0.1:*',
].join('; ')

function sandboxPyCsp(vendor) {
  return [
    'sandbox allow-scripts',
    "default-src 'none'",
    `script-src 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob: ${vendor}`,
    'worker-src blob:',
    `connect-src ${vendor}`,
    'frame-ancestors http://localhost:* http://127.0.0.1:*',
  ].join('; ')
}

// 개발 서버와 preview 에서 /sandbox*.html 에 격리 헤더를, /vendor/pyodide/ 에 CORS 헤더를 붙인다.
function sandboxHeaders() {
  const handler = (req, res, next) => {
    const path = (req.url || '').split('?')[0]
    if (path === '/sandbox.html') {
      res.setHeader('Content-Security-Policy', SANDBOX_CSP)
    } else if (path === '/sandbox-py.html') {
      res.setHeader('Content-Security-Policy', sandboxPyCsp(`http://${req.headers.host}/vendor/pyodide/`))
    } else if (path.startsWith('/vendor/pyodide/')) {
      res.setHeader('Access-Control-Allow-Origin', '*')
    }
    next()
  }
  return {
    name: 'agm-sandbox-headers',
    configureServer(server) { server.middlewares.use(handler) },
    configurePreviewServer(server) { server.middlewares.use(handler) },
  }
}

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [vue(), sandboxHeaders()],
  server: {
    port: 5173,
    proxy: {
      // AI Problem Lab 서버(allgomath-ai). /api 규칙보다 먼저 와야 한다.
      // 서버가 요구하는 출처 비밀 헤더는 셸 환경 변수 ALLGOMATH_AI_ORIGIN_SECRET 에서 읽는다(VITE_ 접두어가 없어 번들에 들어가지 않는다)
      '/api/ai': {
        target: 'http://localhost:8081',
        changeOrigin: true,
        secure: false,
        headers: process.env.ALLGOMATH_AI_ORIGIN_SECRET ? { 'x-allgomath-origin-secret': process.env.ALLGOMATH_AI_ORIGIN_SECRET } : {},
      },
      // API 요청을 Spring Boot로 프록시
      '/api': {
        target: 'http://localhost:8080',
        changeOrigin: true,
        secure: false,
        rewrite: (path) => path
      }
    }
  }
})

import fs from 'node:fs'
import nodePath from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

// public/sandbox*.html 은 운영 값(https://allgomath.com 만)으로 커밋되고 빌드에 그대로 복사된다.
const SANDBOX_DOCS = ['sandbox.html', 'sandbox-py.html']
const PROD_ALLOWED = String.raw`const ALLOWED = /^https:\/\/allgomath\.com$/`
const LOCAL_ALLOWED = String.raw`const ALLOWED = /^(https:\/\/allgomath\.com|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?)$/`
const PROD_VENDOR = 'https://allgomath.com/vendor/pyodide/'
const LOCAL_VENDOR = `${PROD_VENDOR} http://localhost:*/vendor/pyodide/ http://127.0.0.1:*/vendor/pyodide/`

// 개발 서버와 preview 가 응답할 sandbox 문서에 localhost 부모 출처와 Pyodide 경로를 더한다.
function widenForLocal(name, html) {
  if (!html.includes(PROD_ALLOWED)) throw new Error(`${name}: ALLOWED 정규식이 운영 값과 다르다`)
  let out = html.split(PROD_ALLOWED).join(LOCAL_ALLOWED)
  if (name === 'sandbox-py.html') {
    if (!out.includes(PROD_VENDOR)) throw new Error(`${name}: meta CSP 에 ${PROD_VENDOR} 가 없다`)
    out = out.split(PROD_VENDOR).join(LOCAL_VENDOR)
  }
  return out
}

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

// 개발 서버와 preview 에서 /sandbox*.html 을 localhost 허용으로 바꿔 격리 헤더와 함께 응답하고,
// /vendor/pyodide/ 에 CORS 헤더를 붙인다. 문서는 dev 는 public/, preview 는 빌드 출력에서 읽는다.
function sandboxHeaders() {
  let config = null
  const handler = (rootDir) => (req, res, next) => {
    const path = (req.url || '').split('?')[0]
    const name = path.slice(1)
    if (SANDBOX_DOCS.includes(name)) {
      let html
      try {
        html = widenForLocal(name, fs.readFileSync(nodePath.join(rootDir(), name), 'utf8'))
      } catch (err) {
        next(err)
        return
      }
      const csp = name === 'sandbox.html' ? SANDBOX_CSP : sandboxPyCsp(`http://${req.headers.host}/vendor/pyodide/`)
      res.setHeader('Content-Security-Policy', csp)
      res.setHeader('Content-Type', 'text/html; charset=utf-8')
      res.setHeader('Cache-Control', 'no-cache')
      res.end(html)
      return
    }
    if (path.startsWith('/vendor/pyodide/')) res.setHeader('Access-Control-Allow-Origin', '*')
    next()
  }
  return {
    name: 'agm-sandbox-headers',
    configResolved(c) { config = c },
    configureServer(server) { server.middlewares.use(handler(() => config.publicDir)) },
    configurePreviewServer(server) {
      server.middlewares.use(handler(() => nodePath.resolve(config.root, config.build.outDir)))
    },
  }
}

// 빌드 출력의 sandbox 문서에 localhost 허용이 남아 있으면 빌드를 실패시킨다.
function sandboxBuildCheck() {
  let outDir = null
  return {
    name: 'agm-sandbox-build-check',
    apply: 'build',
    configResolved(c) { outDir = nodePath.resolve(c.root, c.build.outDir) },
    closeBundle() {
      for (const name of SANDBOX_DOCS) {
        const html = fs.readFileSync(nodePath.join(outDir, name), 'utf8')
        if (/localhost|127\.0\.0\.1/.test(html)) throw new Error(`dist/${name}: localhost 출처가 남아 있다`)
        if (!html.includes(PROD_ALLOWED)) throw new Error(`dist/${name}: ALLOWED 정규식이 운영 값과 다르다`)
      }
    },
  }
}

// 시각화 패키지. 저장소 안의 packages/scenekit 를 패키지 이름으로 가져온다
const SCENEKIT = fileURLToPath(new URL('./packages/scenekit', import.meta.url))

// 로컬 AI 서버가 요구하는 비밀 헤더 값. 환경 변수가 없으면 옆 폴더 allgomath-ai 의 .env 에서 읽는다.
// 프록시 요청에만 붙고 번들에는 들어가지 않는다. wt/ 아래의 작업 폴더에서는 한 단계 더 올라간다.
function aiOriginSecret() {
  if (process.env.ALLGOMATH_AI_ORIGIN_SECRET) return process.env.ALLGOMATH_AI_ORIGIN_SECRET
  for (const rel of ['../allgomath-ai/.env', '../../allgomath-ai/.env']) {
    const file = fileURLToPath(new URL(rel, import.meta.url))
    if (!fs.existsSync(file)) continue
    const value = /^ALLGOMATH_AI_ORIGIN_SECRET=(.*)$/m.exec(fs.readFileSync(file, 'utf8'))?.[1].trim().replace(/^(['"])(.*)\1$/, '$2')
    if (value) return value
  }
  return ''
}

// AI 서버는 출처로 localhost:5173 만 받는다. 다른 포트의 개발 서버에서도 쓰도록 같은 값으로 보낸다
function aiProxyHeaders() {
  const secret = aiOriginSecret()
  return { origin: 'http://localhost:5173', ...(secret ? { 'x-allgomath-origin-secret': secret } : {}) }
}

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [vue(), sandboxHeaders(), sandboxBuildCheck()],
  resolve: { alias: { '@allgomath/scenekit': SCENEKIT } },
  server: {
    port: 5173,
    proxy: {
      // AI Problem Lab 서버(allgomath-ai). /api 규칙보다 먼저 와야 한다.
      '/api/ai': {
        target: 'http://localhost:8081',
        changeOrigin: true,
        secure: false,
        headers: aiProxyHeaders(),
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

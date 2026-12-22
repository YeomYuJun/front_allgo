// vite build 산출물에 라우트별 정적 HTML을 덧씌운다.
// 산출 키는 확장자 없이 쓴다. S3 웹사이트는 /fractal 요청에 키 fractal 을 그대로 찾는다.
// dist/fractal/index.html 로 두면 그 키가 없어 404 와 함께 오류 문서(index.html, 홈의 껍데기)가 나간다.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { LABS } from '../src/content/labs.js'
import { LEGAL } from '../src/content/legal.js'
import { SITE, routeToKey, buildHead, buildBody, FALLBACK_CSS } from './lib/seoHtml.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DIST = path.join(ROOT, 'dist')

// LABS 의 key 와 응용 카드 파일명이 다른 두 랩만 별칭으로 잇는다.
const CARD_FILE_ALIAS = { life: 'automata', flowfield: 'flow' }

const template = fs.readFileSync(path.join(DIST, 'index.html'), 'utf8')
if (template.includes('prerender-seo')) {
  throw new Error('dist/index.html 이 이미 프리렌더되었다. npx vite build 를 먼저 실행해라.')
}
// 실험실과 고지 페이지를 함께 프리렌더한다. 랩 목록 링크는 LABS 만 쓴다.
const PAGES = { ...LABS, ...LEGAL }
const routes = Object.keys(PAGES)

async function cardsFor(key) {
  const file = path.join(ROOT, 'src/content/applications', `${CARD_FILE_ALIAS[key] ?? key}.js`)
  if (!fs.existsSync(file)) return []
  const mod = await import(`file://${file}`)
  return (mod.default ?? []).map((c) => ({ title: c.title, body: c.body }))
}

// 템플릿의 기본 메타를 걷어낸다. 남겨 두면 라우트별 메타와 중복/충돌한다.
function stripHead(html) {
  return html
    .replace(/<title>[\s\S]*?<\/title>/, '')
    .replace(/<meta name="description"[^>]*>/g, '')
    .replace(/<meta name="keywords"[^>]*>/g, '')
    .replace(/<meta property="og:[^"]*"[^>]*>/g, '')
    .replace(/<meta name="twitter:[^"]*"[^>]*>/g, '')
    .replace(/<link rel="canonical"[^>]*>/g, '')
}

const APP_CONTAINER = /<div id="app"[^>]*>\s*<\/div>/

const manifest = { routes: [] }
for (const route of routes) {
  const c = PAGES[route]
  const cards = await cardsFor(c.key)
  const head = buildHead(route, c)
  const body = buildBody(route, c, LABS, cards)

  let html = stripHead(template)
  if (!html.includes('</head>')) throw new Error('head 종료 태그를 찾지 못했다')
  html = html.replace('</head>', `${head}${FALLBACK_CSS}</head>`)
  // 마운트 컨테이너 치환이 실패하면 빈 껍데기가 배포되므로 빌드를 멈춘다.
  if (!APP_CONTAINER.test(html)) throw new Error(`마운트 컨테이너를 찾지 못했다: ${route}`)
  html = html.replace(APP_CONTAINER, `<div id="app">${body}</div>`)

  const key = routeToKey(route)
  const out = path.join(DIST, key)
  fs.mkdirSync(path.dirname(out), { recursive: true })
  fs.writeFileSync(out, html, 'utf8')
  if (route !== '/') manifest.routes.push({ route, key })
}

const now = new Date().toISOString().slice(0, 10)
fs.writeFileSync(path.join(DIST, 'sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${routes.map((r) => {
  const legal = r in LEGAL
  const priority = r === '/' ? '1.0' : legal ? '0.3' : '0.8'
  return `  <url><loc>${SITE}${r}</loc><lastmod>${now}</lastmod><changefreq>${legal ? 'yearly' : 'weekly'}</changefreq><priority>${priority}</priority></url>`
}).join('\n')}
</urlset>
`, 'utf8')

fs.writeFileSync(path.join(DIST, 'robots.txt'),
  `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`, 'utf8')

// dist 밖(= CI의 CWD)에 쓴다. dist 안에 두면 S3로 올라가고 워크플로가 못 찾는다.
fs.writeFileSync(path.join(ROOT, '.prerender-manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')

console.log(`프리렌더 ${routes.length}개 URL, 확장자 없는 키 ${manifest.routes.length}개`)
console.log(`sitemap ${routes.length}건, robots.txt, .prerender-manifest.json`)

// 빌드 산출물(기본) 또는 라이브 URL(--live)을 검사하고 HTML 리포트를 낸다.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { LABS } from '../src/content/labs.js'
import { LEGAL } from '../src/content/legal.js'

// 고지 페이지도 같은 기준으로 검사한다.
const PAGES = { ...LABS, ...LEGAL }
import { SITE, routeToKey } from './lib/seoHtml.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DIST = path.join(ROOT, 'dist')
const OUT = path.join(ROOT, 'scripts/out')
const live = process.argv.includes('--live')

const MIN_BODY_TEXT = 300
const MIN_INTERNAL_LINKS = 5
const MAX_TITLE = 60
const DESC_MIN = 70
const DESC_MAX = 160

const esc = (s) => String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]))

const rel = (p) => path.relative(ROOT, p).split(path.sep).join('/')

const ENTITY = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ' }

// name 과 content 의 순서가 뒤집힌 마크업도 있어 양방향으로 찾는다.
function metaContent(html, kind, key) {
  const a = html.match(new RegExp(`<meta[^>]*${kind}=["']${key}["'][^>]*content=["']([^"']*)["']`, 'i'))
  if (a) return a[1]
  const b = html.match(new RegExp(`<meta[^>]*content=["']([^"']*)["'][^>]*${kind}=["']${key}["']`, 'i'))
  return b ? b[1] : null
}

// thin content 판정은 head 텍스트를 빼고 body 안쪽만 센다. title 이 섞이면 값이 부풀려진다.
function bodyText(html) {
  const m = html.match(/<body[^>]*>([\s\S]*)<\/body>/i)
  return (m ? m[1] : html)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (e) => ENTITY[e] ?? ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function jsonLdBlocks(html) {
  return [...html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1])
}

async function loadRoute(route) {
  if (live) {
    const res = await fetch(`${SITE}${route}`, { redirect: 'follow' })
    return { html: await res.text(), contentType: res.headers.get('content-type') ?? '', source: `${SITE}${route}`, status: res.status }
  }
  const file = path.join(DIST, routeToKey(route))
  return { html: fs.readFileSync(file, 'utf8'), contentType: null, source: rel(file), status: null }
}

const sitemapPath = path.join(DIST, 'sitemap.xml')
const sitemap = fs.existsSync(sitemapPath) ? fs.readFileSync(sitemapPath, 'utf8') : null

const routes = Object.keys(PAGES)
const titles = new Map()
const descs = new Map()
const results = []

for (const route of routes) {
  const lab = PAGES[route]
  const checks = []
  const add = (name, ok, actual) => checks.push({ name, ok, actual: String(actual) })

  let loaded
  try {
    loaded = await loadRoute(route)
  } catch (err) {
    results.push({ route, ogKey: lab.key, source: '-', bodyLen: 0, checks: [{ name: '문서 로드', ok: false, actual: String(err.message) }] })
    continue
  }
  const { html, contentType, source, status } = loaded

  if (live) add('HTTP 상태', status === 200, status)

  const title = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) ?? [])[1]?.trim() ?? null
  const titleDup = title && titles.has(title)
  if (title) titles.set(title, route)
  add('title', Boolean(title) && title.length <= MAX_TITLE && !titleDup,
    title ? `${title.length}자${titleDup ? ' (중복)' : ''} / ${title}` : '없음')

  const desc = metaContent(html, 'name', 'description')
  const descDup = desc && descs.has(desc)
  if (desc) descs.set(desc, route)
  add('meta description', Boolean(desc) && desc.length >= DESC_MIN && desc.length <= DESC_MAX && !descDup,
    desc ? `${desc.length}자${descDup ? ' (중복)' : ''}` : '없음')

  const canonical = (html.match(/<link[^>]*rel=["']canonical["'][^>]*href=["']([^"']*)["']/i) ?? [])[1] ?? null
  add('link canonical', canonical === `${SITE}${route}`, canonical ?? '없음')

  const h1Count = (html.match(/<h1[\s>]/gi) ?? []).length
  add('h1 1개', h1Count === 1, `${h1Count}개`)

  const text = bodyText(html)
  add(`본문 텍스트 ${MIN_BODY_TEXT}자 이상`, text.length >= MIN_BODY_TEXT, `${text.length}자`)

  const linkCount = (html.match(/<a[^>]*href=["']\//gi) ?? []).length
  add(`내부 링크 ${MIN_INTERNAL_LINKS}개 이상`, linkCount >= MIN_INTERNAL_LINKS, `${linkCount}개`)

  // og:image 는 메타가 가리키는 파일명을 그대로 확인한다. LABS.key 와 라우트 키가 다른 랩이 있다.
  const ogUrl = metaContent(html, 'property', 'og:image')
  const ogFile = ogUrl ? path.basename(new URL(ogUrl, SITE).pathname) : null
  const ogExists = ogFile ? fs.existsSync(path.join(ROOT, 'public/og', ogFile)) : false
  add('og:image', Boolean(ogUrl) && ogExists, ogUrl ? `${ogUrl} / public/og/${ogFile} ${ogExists ? '존재' : '없음'}` : '메타 없음')

  const lds = jsonLdBlocks(html)
  let ldOk = lds.length === 2
  const ldTypes = []
  for (const raw of lds) {
    try {
      const o = JSON.parse(raw)
      if (!o['@type']) ldOk = false
      ldTypes.push(o['@type'] ?? '(@type 없음)')
    } catch {
      ldOk = false
      ldTypes.push('(파싱 실패)')
    }
  }
  add('JSON-LD 2개', ldOk, `${lds.length}개 [${ldTypes.join(', ')}]`)

  const inSitemap = sitemap !== null && sitemap.includes(`<loc>${SITE}${route}</loc>`)
  add('sitemap 등재', inSitemap, sitemap === null ? 'dist/sitemap.xml 없음' : inSitemap ? '있음' : '없음')

  if (live) add('Content-Type', (contentType ?? '').includes('text/html'), contentType || '없음')

  results.push({ route, ogKey: lab.key, source, bodyLen: text.length, checks })
}

const total = results.reduce((n, r) => n + r.checks.length, 0)
const failed = results.flatMap((r) => r.checks.filter((c) => !c.ok).map((c) => ({ route: r.route, name: c.name, actual: c.actual })))
const avgBody = Math.round(results.reduce((n, r) => n + r.bodyLen, 0) / (results.length || 1))

const badge = (ok) => `<span class="${ok ? 'pass' : 'fail'}">${ok ? 'PASS' : 'FAIL'}</span>`

const cards = results.map((r) => `<section class="card">
<h2>${esc(r.route)} <em>${esc(r.source)}</em></h2>
<div class="row">
<figure><img src="../../public/og/${esc(r.ogKey)}.png" alt="${esc(r.route)} og image" loading="lazy" /><figcaption>public/og/${esc(r.ogKey)}.png</figcaption></figure>
<table><thead><tr><th>항목</th><th>결과</th><th>실제 값</th></tr></thead><tbody>
${r.checks.map((c) => `<tr class="${c.ok ? '' : 'bad'}"><td>${esc(c.name)}</td><td>${badge(c.ok)}</td><td>${esc(c.actual)}</td></tr>`).join('\n')}
</tbody></table>
</div>
</section>`).join('\n')

const failList = failed.length
  ? `<table class="wide"><thead><tr><th>라우트</th><th>항목</th><th>실제 값</th></tr></thead><tbody>${failed.map((f) => `<tr><td>${esc(f.route)}</td><td>${esc(f.name)}</td><td>${esc(f.actual)}</td></tr>`).join('')}</tbody></table>`
  : '<p class="pass">실패한 항목이 없습니다.</p>'

const html = `<title>AllgoMath SEO 검증 리포트</title>
<style>
:root{color-scheme:dark}
body{margin:0;padding:40px 24px 80px;background:#0d0f11;color:#e6e8ea;font:14px/1.7 system-ui,'Malgun Gothic',sans-serif}
main{max-width:1060px;margin:0 auto}
h1{font-size:20px;margin:0 0 24px;color:#e6e8ea;font-weight:600}
.headline{border:1px solid #a3e635;border-radius:8px;padding:22px 24px;margin:0 0 28px;background:#12160f}
.headline b{display:block;font-size:26px;line-height:1.4;color:#a3e635;font-weight:700}
.headline span{display:block;margin-top:8px;font-size:13px;color:#8b9199}
.meta{color:#8b9199;font-size:13px;margin:0 0 28px}
h2{font-size:15px;margin:0 0 12px;color:#e6e8ea;font-weight:600}
h2 em{font-style:normal;font-size:12px;color:#8b9199;margin-left:8px}
h3{font-size:14px;margin:36px 0 12px;color:#a3e635;font-weight:600}
.card{border:1px solid #23282d;border-radius:8px;padding:18px 20px;margin:0 0 16px;background:#111417}
.row{display:flex;gap:20px;align-items:flex-start;flex-wrap:wrap}
figure{margin:0;flex:0 0 260px}
figure img{display:block;width:260px;aspect-ratio:1200/630;object-fit:cover;background:#1a1e22;border:1px solid #23282d;border-radius:6px}
figcaption{margin-top:6px;font-size:11px;color:#8b9199;word-break:break-all}
table{border-collapse:collapse;flex:1 1 460px;min-width:0}
table.wide{width:100%;margin-bottom:8px}
th,td{border-bottom:1px solid #23282d;padding:6px 10px;text-align:left;vertical-align:top;font-size:13px;word-break:break-all}
th{color:#8b9199;font-weight:500;font-size:12px}
tr.bad td{background:#1c1214}
.pass{color:#7ee787;font-weight:600}
.fail{color:#ff7b72;font-weight:600}
pre{background:#111417;border:1px solid #23282d;border-radius:6px;padding:14px 16px;overflow-x:auto;font:12px/1.8 'Space Mono',ui-monospace,monospace;color:#c8ccd0}
</style>
<main>
<div class="headline">
<b>서버가 반환하는 본문 텍스트: 이전 0자 -&gt; 현재 평균 ${avgBody}자</b>
<span>이전 0자는 실측값이다. 조치 전 모든 경로가 1473바이트 빈 껍데기였다.</span>
</div>
<h1>AllgoMath SEO 검증 리포트</h1>
<p class="meta">
대상 ${live ? `라이브 (${esc(SITE)})` : '빌드 산출물 (dist/)'} ·
라우트 ${results.length}개 · 검사 ${total}건 ·
<span class="pass">PASS ${total - failed.length}</span> ·
<span class="${failed.length ? 'fail' : 'pass'}">FAIL ${failed.length}</span>
</p>
<h3>실패 항목</h3>
${failList}
<h3>라우트별 검사</h3>
${cards}
<h3>직접 대조</h3>
<pre>curl -s ${esc(SITE)}/fractal | wc -c            # 조치 전 1473
curl -s ${esc(SITE)}/fractal | grep -o '&lt;h1&gt;.*&lt;/h1&gt;'</pre>
</main>
`

fs.mkdirSync(OUT, { recursive: true })
const reportPath = path.join(OUT, 'seo-report.html')
fs.writeFileSync(reportPath, html, 'utf8')

for (const r of results) {
  const bad = r.checks.filter((c) => !c.ok)
  console.log(`${bad.length ? 'FAIL' : 'PASS'} ${r.route.padEnd(24)} 본문 ${String(r.bodyLen).padStart(4)}자${bad.length ? `  -> ${bad.map((c) => c.name).join(', ')}` : ''}`)
}
console.log(`\n대상 ${live ? 'live' : 'dist'} / 라우트 ${results.length}개 / 검사 ${total}건 / PASS ${total - failed.length} / FAIL ${failed.length}`)
console.log(`본문 텍스트 평균 ${avgBody}자 (이전 0자)`)
console.log(`리포트 ${rel(reportPath)}`)

if (failed.length) process.exit(1)

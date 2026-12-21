// 개발 서버의 /dev/stage 예시에서 프레임 간격을 잰다. 시스템 Chrome 을 headless 로 띄운다(1440x900, DPR 1).
// 사용: node scripts/stage-perf.mjs <결과 json 경로> <base 주소> <예시>... [--webgl2]
// 예: node scripts/stage-perf.mjs out/perf.json http://localhost:5173 maze sort lcs3 dijkstra
// <예시> 는 src/components/dev/stage/samples.js 의 id 다. 없는 id 는 첫 예시(maze)로 열린다
// --webgl2 는 navigator.gpu 를 지워 WebGPURenderer 를 WebGL2 백엔드로 내린다.
// 예시마다 마지막 프레임에서 1.5초 끌어 예열한 뒤 (1) 4초 동안 카메라를 끄는 동안, (2) 처음부터 속도 20 으로 4초 재생하는 동안의
// requestAnimationFrame 간격(ms)의 p50, p95, 최대, 평균을 적는다. GPU 이름은 WebGPU 어댑터 정보와 WebGL 렌더러 문자열로 적는다.
import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const args = process.argv.slice(2)
const [outFile, base, ...rest] = args
const webgl2 = rest.includes('--webgl2')
const samples = rest.filter((a) => !a.startsWith('--'))
if (!outFile || !base || !samples.length) {
  console.log('사용: node scripts/stage-perf.mjs <결과 json 경로> <base 주소> <예시>... [--webgl2]')
  process.exit(1)
}

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
if (webgl2) await page.addInitScript(() => { try { delete Navigator.prototype.gpu } catch (e) { /* 지우지 못하면 그대로 둔다 */ } })
const errors = []
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
page.on('pageerror', (e) => errors.push(String(e)))

/* 간격 배열의 p50, p95, 최대, 평균(소수 한 자리) */
function stats(a) {
  if (!a.length) return { n: 0 }
  const s = a.slice().sort((x, y) => x - y)
  const q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))]
  const r1 = (v) => Math.round(v * 10) / 10
  return { n: s.length, p50: r1(q(0.5)), p95: r1(q(0.95)), max: r1(s[s.length - 1]), mean: r1(s.reduce((x, y) => x + y, 0) / s.length) }
}

async function startGaps() {
  await page.evaluate(() => {
    window.__gaps = []
    window.__gapRun = true
    let last = 0
    const f = (t) => { if (last) window.__gaps.push(t - last); last = t; if (window.__gapRun) requestAnimationFrame(f) }
    requestAnimationFrame(f)
  })
}

async function stopGaps() { return page.evaluate(() => { window.__gapRun = false; return window.__gaps }) }

/* 캔버스 가운데를 누른 채 ms 동안 좌우로 끈다 */
async function drag(ms) {
  const b = await page.locator('.sl-canvas').boundingBox()
  const cx = b.x + b.width / 2, cy = b.y + b.height / 2
  await page.mouse.move(cx, cy)
  await page.mouse.down()
  const t0 = Date.now()
  let k = 0
  while (Date.now() - t0 < ms) {
    await page.mouse.move(cx + Math.sin(k / 18) * 260, cy + Math.cos(k / 27) * 60)
    await page.waitForTimeout(8)
    k++
  }
  await page.mouse.up()
}

await page.goto(`${base}/dev/stage?sample=${samples[0]}`)
const gpu = await page.evaluate(async () => {
  const out = { ua: navigator.userAgent, webgpu: !!navigator.gpu }
  if (navigator.gpu) {
    const ad = await navigator.gpu.requestAdapter()
    if (ad && ad.info) out.adapter = { vendor: ad.info.vendor, architecture: ad.info.architecture, device: ad.info.device, description: ad.info.description }
  }
  const gl = document.createElement('canvas').getContext('webgl2')
  const ext = gl && gl.getExtension('WEBGL_debug_renderer_info')
  if (ext) out.gl = gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)
  return out
})

const results = { gpu, webgl2Forced: webgl2, viewport: '1440x900', dpr: 1, headless: true, samples: {} }
for (const id of samples) {
  await page.goto(`${base}/dev/stage?sample=${id}&head=99999`)
  await page.waitForFunction(() => window.__stageLab && window.__stageLab.stat().total > 0, null, { timeout: 60000 })
  const status = await page.evaluate(() => document.querySelector('.sl-status').textContent)
  await page.waitForFunction(() => { const i = window.__stageLab.renderer.info(); return !i || i.settled }, null, { timeout: 20000 }).catch(() => {})
  await page.waitForTimeout(500)
  await drag(1500)
  await page.waitForTimeout(800)
  await startGaps()
  await drag(4000)
  const dragGaps = await stopGaps()
  const info = await page.evaluate(() => { const i = window.__stageLab.renderer.info() || {}; return { backend: i.backend, plates: i.plates, raised: i.raised, solids: i.solids } })
  await page.waitForTimeout(600)
  await page.evaluate(() => { const l = window.__stageLab.lab; l.reset(); l.setSpeed(20); l.play() })
  await startGaps()
  await page.waitForTimeout(4000)
  const playGaps = await stopGaps()
  const playStat = await page.evaluate(() => { const s = window.__stageLab.stat(); window.__stageLab.lab.pause(); return `${s.frame}/${s.total}` })
  results.samples[id] = { status, ...info, drag: stats(dragGaps), play: stats(playGaps), playStat }
  console.log(id, JSON.stringify(results.samples[id]))
}
results.errors = errors.filter((e) => !e.includes('status of 500'))
results.errors500 = errors.length - results.errors.length
fs.mkdirSync(path.dirname(path.resolve(outFile)), { recursive: true })
fs.writeFileSync(outFile, JSON.stringify(results, null, 2))
console.log('gpu', JSON.stringify(gpu))
if (results.errors.length) console.log('ERRORS', results.errors.slice(0, 10))
await browser.close()

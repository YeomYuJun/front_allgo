// 개발 서버의 /dev/stage 화면을 예시마다 찍는다. 사용: node scripts/stage-shots.mjs <출력 폴더> <base 주소> <예시:프레임[:3d|2d[:높이]]>...
// 예: node scripts/stage-shots.mjs out http://localhost:5173 maze:32 lcs3:60 floor:32:3d:1
// 선택 인자: --settle 은 고정 대기 뒤 무대의 움직임이 멈출 때까지(최대 10초) 더 기다린다. --reduced 는 움직임 줄이기 설정으로 연다
import { chromium } from 'playwright'
import path from 'node:path'
import fs from 'node:fs'

const argv = process.argv.slice(2)
const flags = new Set(argv.filter((a) => a.startsWith('--')))
const [outDir, base, ...jobs] = argv.filter((a) => !a.startsWith('--'))
fs.mkdirSync(outDir, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, ...(flags.has('--reduced') ? { reducedMotion: 'reduce' } : {}) })
const errors = []
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
page.on('pageerror', (e) => errors.push(String(e)))
for (const job of jobs) {
  const [sample, head = '0', mode = '3d', depth = '1'] = job.split(':')
  await page.goto(`${base}/dev/stage?sample=${sample}&head=${head}&mode=${mode}&depth=${depth}`)
  await page.waitForFunction(() => window.__stageLab && window.__stageLab.stat().total > 0, null, { timeout: 20000 }).catch(() => {})
  await page.waitForTimeout(1500)
  if (flags.has('--settle')) await page.waitForFunction(() => { const i = window.__stageLab.renderer.info(); return !i || i.settled }, null, { timeout: 10000 }).catch(() => console.log(job, 'not settled'))
  const info = await page.evaluate(() => ({ stat: window.__stageLab.stat().frame + '/' + window.__stageLab.stat().total, cur: window.__stageLab.renderer.current(), info: window.__stageLab.renderer.info(), status: document.querySelector('.sl-status').textContent }))
  const file = path.join(outDir, `${sample}-${head}-${mode}-${depth}.png`)
  await page.locator('.sl-canvas').screenshot({ path: file })
  console.log(job, JSON.stringify({ stat: info.stat, cur: info.cur, status: info.status, cam: info.info && info.info.camera, plates: info.info && info.info.plates, backend: info.info && info.info.backend }))
}
if (errors.length) console.log('ERRORS', errors.slice(0, 10))
await browser.close()

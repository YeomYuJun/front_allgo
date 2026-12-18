// 재생 녹화 도구. 저장한 실행 기록(JSON)을 개발 서버의 AI Problem Lab 화면에 열고(window.__agmOpenRecord),
// 재생 버튼으로 처음부터 끝까지 재생하는 동안 화면을 녹화한다. 녹화는 ai-video-sheet.mjs 로 시트와 전환 프레임을 만든다.
// 페이지 주소에 운영 빌드의 설정(deploy-frontend.yml 의 VITE_AI_RENDERER=kit, VITE_AI_DIRECT=on)을 붙여 운영과 같은 렌더러로 그린다.
// Claude API 를 부르지 않는다. 사용법과 옵션은 eval/README.md 의 "화면 녹화 검토".

import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PLAY_LIMIT_MS = 180000
// 운영 빌드와 같은 재생 설정(개발 서버는 주소의 값을 읽는다)
const PROD_QUERY = 'renderer=kit&direct=on'

function parseArgs(argv) {
  const o = { files: [], caseName: null, out: null, port: 5180, W: 2538, H: 1306, scale: 1.5, speed: 2, sheet: true, query: PROD_QUERY, help: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    const need = () => { if (argv[i + 1] == null) throw new Error(`${a} needs a value`); return argv[++i] }
    if (a === '--help' || a === '-h') o.help = true
    else if (a === '--case') o.caseName = need()
    else if (a === '--out') o.out = path.resolve(need())
    else if (a === '--port') o.port = Number(need())
    else if (a === '--speed') o.speed = Number(need())
    else if (a === '--no-sheet') o.sheet = false
    else if (a === '--query') o.query = need()
    else if (a === '--size') {
      const m = /^(\d+)x(\d+)$/.exec(need())
      if (!m) throw new Error('--size needs WxH')
      o.W = Number(m[1]); o.H = Number(m[2])
    } else if (a.startsWith('--')) throw new Error(`unknown option ${a}`)
    else o.files.push(path.resolve(a))
  }
  return o
}

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8').replace(/^﻿/, ''))

/* 속도 막대(재생 조작대의 .rate)를 v 로 옮긴다. input[type=range] 의 값을 바꾸고 input 이벤트를 낸다. 옮겼으면 true */
async function setSpeed(page, v) {
  return page.evaluate((val) => {
    const input = document.querySelector('.rate input[type=range]')
    if (!input) return false
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
    set.call(input, String(val))
    input.dispatchEvent(new Event('input', { bubbles: true }))
    return Number(input.value) === val
  }, v)
}

function findFfmpeg() {
  const exe = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'
  if (process.env.FFMPEG_DIR && existsSync(path.join(process.env.FFMPEG_DIR, exe))) return path.join(process.env.FFMPEG_DIR, exe)
  if (spawnSync('ffmpeg', ['-version']).status === 0) return 'ffmpeg'
  const pkgs = path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Packages')
  if (!existsSync(pkgs)) return null
  for (const d of readdirSync(pkgs).filter((n) => n.startsWith('Gyan.FFmpeg'))) {
    for (const sub of readdirSync(path.join(pkgs, d))) {
      const f = path.join(pkgs, d, sub, 'bin', exe)
      if (existsSync(f)) return f
    }
  }
  return null
}

async function main() {
  const o = parseArgs(process.argv.slice(2))
  if (o.help || !o.files.length) {
    console.log('usage: node scripts/ai-playback.mjs <record.json...> [--case name] [--out dir] [--speed 2] [--size 2538x1306] [--query renderer=kit&direct=on] [--no-sheet] [--port 5180]')
    return
  }
  const outDir = o.out || path.join(ROOT, 'eval', 'out', 'review', o.caseName || new Date().toISOString().slice(0, 10), 'playback')
  mkdirSync(outDir, { recursive: true })
  const { createServer } = await import('vite')
  const { chromium } = await import('playwright')
  const vite = await createServer({ root: ROOT, configFile: path.join(ROOT, 'vite.config.js'), logLevel: 'warn', clearScreen: false, server: { host: 'localhost', port: o.port, strictPort: true, hmr: false } })
  await vite.listen()
  const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] })
  const made = []
  try {
    // 녹화 전에 한 번 열어 개발 서버의 첫 번들링을 끝낸다(녹화 앞에 빈 화면이 길게 남지 않게)
    const warm = await browser.newPage()
    await warm.goto(`http://localhost:${o.port}/ai-problem-lab`, { timeout: 180000 })
    await warm.waitForFunction(() => typeof window.__agmOpenRecord === 'function', null, { timeout: 120000 })
    await warm.close()
    for (const file of o.files) {
      const rec = readJson(file)
      const name = path.basename(file).replace(/\.json$/i, '')
      const ctx = await browser.newContext({ viewport: { width: o.W, height: o.H }, deviceScaleFactor: o.scale, recordVideo: { dir: outDir, size: { width: o.W, height: o.H } } })
      const t0 = Date.now()
      const page = await ctx.newPage()
      page.on('pageerror', (e) => console.error(`[page] ${e.message}`))
      await page.goto(`http://localhost:${o.port}/ai-problem-lab?${o.query}`, { timeout: 180000 })
      await page.waitForFunction(() => typeof window.__agmOpenRecord === 'function', null, { timeout: 60000 })
      const ok = await page.evaluate((r) => window.__agmOpenRecord(r), rec)
      if (!ok) { console.log(`${name}: not a saved record`); await ctx.close(); continue }
      const play = page.getByRole('button', { name: '재생', exact: true })
      await play.waitFor({ timeout: 60000 })
      if (!(await setSpeed(page, o.speed))) console.log(`${name}: speed slider not found, playing at the page default`)
      await page.locator('.pic').first().scrollIntoViewIfNeeded()
      await page.waitForTimeout(2500)
      // 무대 상자(재생 그림과 단계 줄)의 화면 자리. 녹화를 이 상자로 자른다
      const box = await page.locator('.pic').first().boundingBox()
      const tPlay = Date.now()
      await play.click()
      // 재생이 끝나면 버튼 글자가 다시 "재생" 이 된다
      await page.getByRole('button', { name: '멈춤', exact: true }).waitFor({ timeout: 10000 }).catch(() => {})
      await page.getByRole('button', { name: '재생', exact: true }).waitFor({ timeout: PLAY_LIMIT_MS }).catch(() => console.log(`${name}: playback did not finish in ${PLAY_LIMIT_MS / 1000}s`))
      await page.waitForTimeout(2000)
      const video = page.video()
      await ctx.close()
      const raw = video ? await video.path() : null
      if (!raw || !existsSync(raw)) { console.log(`${name}: no video`); continue }
      const full = path.join(outDir, `${name}.webm`)
      renameSync(raw, full)
      // 재생을 누르기 1초 전부터, 무대 상자만 남긴다
      const dest = path.join(outDir, `${name}.mp4`)
      const ff = findFfmpeg()
      if (ff && box) {
        const even = (v) => Math.max(2, Math.floor(v / 2) * 2)
        const crop = `crop=${even(box.width)}:${even(box.height)}:${Math.max(0, Math.round(box.x))}:${Math.max(0, Math.round(box.y))}`
        const ss = Math.max(0, (tPlay - t0) / 1000 - 1).toFixed(2)
        const r = spawnSync(ff, ['-y', '-v', 'error', '-ss', ss, '-i', full, '-vf', crop, '-an', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', dest], { encoding: 'utf8' })
        if (r.status === 0) { made.push(dest); console.log(`${name}: ${dest}`); continue }
        console.log(`${name}: crop failed, keeping ${full}`)
      }
      made.push(full)
      console.log(`${name}: ${full}`)
    }
  } finally {
    await browser.close().catch(() => {})
    await vite.close().catch(() => {})
  }
  if (o.sheet && made.length) {
    const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'ai-video-sheet.mjs'), ...made, '--out', outDir], { encoding: 'utf8', stdio: 'inherit' })
    if (r.status !== 0) process.exit(r.status || 1)
  }
}

main().catch((e) => {
  console.error(e.message)
  process.exit(1)
})

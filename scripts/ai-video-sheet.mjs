// 화면 녹화 분석 도구. 녹화(mp4) 마다 초당 1장(--fps)을 시각 표시와 함께 이어 붙인 컨택트 시트와,
// 화면이 바뀐 구간마다 전환 도중과 끝난 뒤의 원본 해상도 프레임을 뽑는다. ffmpeg 를 쓰고 Claude API 를 부르지 않는다.
// 사용법과 옵션은 eval/README.md 의 "화면 녹화 검토".

import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
// Windows 캡처 도구가 녹화를 두는 폴더
const RECORD_DIR = path.join(os.homedir(), 'Videos', '화면 녹화')
const FONT = 'C\\:/Windows/Fonts/consola.ttf'

function parseArgs(argv) {
  const o = { videos: [], latest: 0, out: null, caseName: null, fps: 1, cols: 3, rows: 6, width: 640, gap: 0.25, split: 0.95, maxChanges: 80, help: false }
  const need = (i) => {
    if (argv[i + 1] == null) throw new Error(`${argv[i]} needs a value`)
    return argv[i + 1]
  }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--help' || a === '-h') o.help = true
    else if (a === '--latest') o.latest = Number(need(i++))
    else if (a === '--out') o.out = path.resolve(need(i++))
    else if (a === '--case') o.caseName = need(i++)
    else if (a === '--fps') o.fps = Number(need(i++))
    else if (a === '--cols') o.cols = Number(need(i++))
    else if (a === '--rows') o.rows = Number(need(i++))
    else if (a === '--width') o.width = Number(need(i++))
    else if (a === '--gap') o.gap = Number(need(i++))
    else if (a === '--split') o.split = Number(need(i++))
    else if (a === '--max-changes') o.maxChanges = Number(need(i++))
    else if (a.startsWith('--')) throw new Error(`unknown option ${a}`)
    else o.videos.push(path.resolve(a))
  }
  return o
}

/* ffmpeg, ffprobe 실행 파일. 환경 변수 FFMPEG_DIR, PATH, winget 설치 폴더 순으로 찾는다 */
function findTool(name) {
  const exe = process.platform === 'win32' ? `${name}.exe` : name
  if (process.env.FFMPEG_DIR && existsSync(path.join(process.env.FFMPEG_DIR, exe))) return path.join(process.env.FFMPEG_DIR, exe)
  const probe = spawnSync(name, ['-version'], { encoding: 'utf8' })
  if (probe.status === 0) return name
  const pkgs = path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Packages')
  if (existsSync(pkgs)) {
    for (const d of readdirSync(pkgs).filter((n) => n.startsWith('Gyan.FFmpeg'))) {
      for (const sub of readdirSync(path.join(pkgs, d))) {
        const f = path.join(pkgs, d, sub, 'bin', exe)
        if (existsSync(f)) return f
      }
    }
  }
  throw new Error(`${name} not found. Install it (winget install Gyan.FFmpeg) or set FFMPEG_DIR`)
}

function run(tool, args) {
  const r = spawnSync(tool, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  if (r.status !== 0) throw new Error(`${path.basename(tool)} failed: ${(r.stderr || '').split('\n').slice(-6).join('\n')}`)
  return r
}

/* 녹화 폴더에서 최근 것부터 n 개 */
function latestVideos(n) {
  if (!existsSync(RECORD_DIR)) throw new Error(`no recording folder ${RECORD_DIR}`)
  return readdirSync(RECORD_DIR).filter((f) => /\.(mp4|mkv|webm|mov)$/i.test(f))
    .map((f) => path.join(RECORD_DIR, f))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)
    .slice(0, n)
}

function probe(ffprobe, file) {
  const r = run(ffprobe, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,r_frame_rate:format=duration', '-of', 'json', file])
  const j = JSON.parse(r.stdout)
  const s = j.streams[0] || {}
  const [a, b] = String(s.r_frame_rate || '0/1').split('/').map(Number)
  return { width: s.width, height: s.height, fps: b ? a / b : 0, duration: Number(j.format && j.format.duration) || 0 }
}

/* 파일 이름에 쓸 수 있는 이름. 공백과 특수 문자는 - 로 */
const slug = (s) => s.replace(/\.[^.]+$/, '').replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '')

const fmtTime = (t) => {
  const m = Math.floor(t / 60), s = t - m * 60
  return `${String(m).padStart(2, '0')}:${s.toFixed(3).padStart(6, '0')}`
}

function sheets(ffmpeg, file, dir, o, info) {
  const per = o.cols * o.rows
  const count = Math.max(1, Math.ceil(info.duration * o.fps))
  const pages = Math.ceil(count / per)
  const stamp = `drawtext=fontfile='${FONT}':text='%{pts\\:hms}':x=8:y=8:fontsize=28:fontcolor=yellow:box=1:boxcolor=black@0.6`
  const vf = `fps=${o.fps},scale=${o.width}:-1,${stamp},tile=${o.cols}x${o.rows}`
  run(ffmpeg, ['-y', '-v', 'error', '-i', file, '-vf', vf, '-frames:v', String(pages), '-q:v', '3', path.join(dir, 'sheet-%02d.jpg')])
  return { pages, count }
}

/*
 * 화면이 바뀐 구간(burst)을 찾는다. mpdecimate 로 거의 같은 프레임을 버리고 남은 프레임의 시각을 gap 초보다 가깝게 이어지는
 * 묶음으로 나눈다. 묶음마다 가운데(전환 도중) 프레임과 끝난 뒤(gap/2 초 뒤) 프레임을 원본 해상도로 뽑는다.
 * 반환: [{ start, end, files: { mid, settled } }]
 */
function changes(ffmpeg, file, dir, o, info) {
  const sub = path.join(dir, 'changes')
  mkdirSync(sub, { recursive: true })
  const r = run(ffmpeg, ['-v', 'info', '-i', file, '-vf', 'mpdecimate,showinfo', '-an', '-f', 'null', '-'])
  const times = [...r.stderr.matchAll(/pts_time:([\d.]+)/g)].map((m) => Number(m[1]))
  const bursts = []
  // 재생 중에는 발광이 다음 단계까지 남아 화면이 멈추지 않으므로, 묶음이 split 초보다 길면 그 길이마다 끊는다
  for (const t of times) {
    const last = bursts[bursts.length - 1]
    if (last && t - last.end <= o.gap && t - last.start < o.split) last.end = t
    else bursts.push({ start: t, end: t })
  }
  const kept = bursts.slice(0, o.maxChanges)
  const stamp = `drawtext=fontfile='${FONT}':text='%{pts\\:hms}':x=8:y=8:fontsize=24:fontcolor=yellow:box=1:boxcolor=black@0.6`
  const grab = (t, name) => {
    const at = Math.max(0, Math.min(info.duration - 0.05, t))
    // -copyts 로 원래 시각을 글자에 남긴다
    run(ffmpeg, ['-y', '-v', 'error', '-copyts', '-ss', at.toFixed(3), '-i', file, '-vf', stamp, '-frames:v', '1', path.join(sub, name)])
    return name
  }
  kept.forEach((b, i) => {
    const n = String(i + 1).padStart(3, '0')
    const next = kept[i + 1]
    const after = Math.min(b.end + o.gap / 2, next ? next.start - 0.02 : Infinity)
    b.files = { settled: grab(after, `${n}-settled.png`) }
    if (b.end - b.start >= 0.1) b.files.mid = grab((b.start + b.end) / 2, `${n}-mid.png`)
  })
  return { bursts: kept, total: bursts.length }
}

function main() {
  const o = parseArgs(process.argv.slice(2))
  if (o.help || (!o.videos.length && !o.latest)) {
    console.log('usage: node scripts/ai-video-sheet.mjs <video...> | --latest N [--case name] [--out dir] [--fps 1] [--cols 3] [--rows 6] [--width 640] [--gap 0.25] [--split 0.95] [--max-changes 80]')
    return
  }
  const ffmpeg = findTool('ffmpeg')
  const ffprobe = findTool('ffprobe')
  const videos = [...o.videos, ...(o.latest ? latestVideos(o.latest).reverse() : [])]
  const base = o.out || path.join(ROOT, 'eval', 'out', 'review', o.caseName || new Date().toISOString().slice(0, 10))
  mkdirSync(base, { recursive: true })
  const lines = []
  for (const file of videos) {
    if (!existsSync(file)) throw new Error(`no such file ${file}`)
    const info = probe(ffprobe, file)
    const dir = path.join(base, slug(path.basename(file)))
    mkdirSync(dir, { recursive: true })
    const sh = sheets(ffmpeg, file, dir, o, info)
    const ch = changes(ffmpeg, file, dir, o, info)
    const head = `## ${path.basename(file)}\n\n- 길이 ${info.duration.toFixed(1)}초, ${info.width}x${info.height}, ${info.fps.toFixed(0)}fps\n- 시트 ${sh.pages}장(${o.fps}fps, ${sh.count}칸): ${path.relative(base, dir)}/sheet-NN.jpg\n- 화면이 바뀐 구간 ${ch.total}개${ch.total > ch.bursts.length ? `(앞 ${ch.bursts.length}개만 뽑음)` : ''}: ${path.relative(base, dir)}/changes/ 의 NNN-settled.png(끝난 뒤), NNN-mid.png(전환 도중)`
    const rows = ch.bursts.map((b, i) => `| ${String(i + 1).padStart(3, '0')} | ${fmtTime(b.start)} | ${fmtTime(b.end)} | ${b.files.mid ? 'mid, ' : ''}settled |`)
    lines.push(`${head}\n\n| 구간 | 시작 | 끝 | 프레임 |\n|---|---|---|---|\n${rows.join('\n')}\n`)
    console.log(`${path.basename(file)}: ${info.duration.toFixed(1)}s, ${sh.pages} sheet(s), ${ch.total} change burst(s) -> ${dir}`)
  }
  writeFileSync(path.join(base, 'video.md'), `# 녹화 시트\n\n${lines.join('\n')}`, 'utf8')
  console.log(`index: ${path.join(base, 'video.md')}`)
}

try {
  main()
} catch (e) {
  console.error(e.message)
  process.exit(1)
}

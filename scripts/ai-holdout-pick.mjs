// 검증 세트 추첨의 뒷부분. 칸마다 무작위 순서로 놓인 후보(브라우저로 solved.ac 검색 결과를 읽어 만든 candidates.txt)를 앞에서부터 보며
// 백준 문제 페이지의 제외 조건을 검사해 칸의 문제 수만큼 고른다. Claude API 를 부르지 않는다. 절차는 eval/README.md 의 "검증 세트" 절.
// 사용: node scripts/ai-holdout-pick.mjs <candidates.txt> [--out <폴더>] [--decisions <파일.json>] [--inspect]
//       node scripts/ai-holdout-pick.mjs <candidates.txt> --apply <문제 폴더> [--set-file <eval/sets/이름.txt>]  (가져온 문제 파일에 notes 와 expected.views 를 적고 세트 목록을 쓴다)
// 출력: <out>/picks.json(고른 문제), picks.md(칸별로 고른 문제와 건너뛴 후보의 사유), boj-cache/<번호>.json(페이지 검사 결과. 지문 발췌가 있어 git 밖에 둔다)

import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { withBojSlot } from './ai-eval.mjs'

// 한 칸에서 뽑는 문제 수: 유형 안 칸(:S, :G)은 1, 그 밖의 유형 칸(:O)은 5
const NEED = { S: 1, G: 1, O: 5 }
// 사람이 유형을 판정해야 하는 칸(solved.ac 에 해당 태그가 없다). decisions 파일에 번호마다 ok 또는 거절 사유를 적는다
const MANUAL = /^dp-(1d|2d|interval):/
const LEVELS = ['', 'B5', 'B4', 'B3', 'B2', 'B1', 'S5', 'S4', 'S3', 'S2', 'S1', 'G5', 'G4', 'G3', 'G2', 'G1', 'P5', 'P4', 'P3', 'P2', 'P1']
// 문제 페이지의 라벨 중 제외하는 것: 스페셜 저지, 인터랙티브, 함수 구현, 투 스텝, 클래스 구현
const BAD_LABELS = { spj: '스페셜 저지', interactive: '인터랙티브', func: '함수 구현', 'two-steps': '투 스텝', class: '클래스 구현' }

/*
 * 후보 파일. 줄 형식: 칸|등급 구간|N<검색 결과 수>|skip<뺀 수>|번호.등급,...  (# 뒤는 주석)
 * 칸 이름은 <유형>:<S|G|O>[숫자]. 숫자가 붙은 줄(예: matching-flow:O2)은 같은 칸의 다음 후보 목록(등급 구간을 넓힌 것)이다
 */
export function parseCandidates(text) {
  const cells = []
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim()
    if (!line) continue
    const [key, band, n, , list] = line.split('|')
    const m = /^([a-z0-9-]+):([SGO])(\d*)$/.exec(key || '')
    if (!m) throw new Error(`bad cell name: ${key}`)
    const cands = (list || '').split(',').map((s) => s.trim()).filter(Boolean).map((s) => { const [id, level] = s.split('.'); return { id: Number(id), level: Number(level) } })
    const name = `${m[1]}:${m[2]}`
    let cell = cells.find((c) => c.key === name)
    if (!cell) { cell = { key: name, type: m[1], slot: m[2], lists: [] }; cells.push(cell) }
    cell.lists.push({ band: band === 'null' ? null : band, total: Number(String(n).replace(/^N/, '')) || 0, cands })
  }
  return cells
}

/* 문제 페이지 HTML 에서 제외 조건에 쓰는 값만 꺼낸다 */
export function inspectPage(html) {
  const labels = [...html.matchAll(/problem-label-([a-z-]+)/g)].map((m) => m[1])
  const title = (/<span id="problem_title">([\s\S]*?)<\/span>/.exec(html) || [])[1] || ''
  const from = html.indexOf('id="problem_description"')
  const to = [html.indexOf('id="source"'), html.indexOf('id="problem_tags"'), html.length].filter((i) => i > from).sort((a, b) => a - b)[0]
  // 여는 태그의 나머지(class 속성)는 글에서 뺀다
  const body = from >= 0 ? html.slice(html.indexOf('>', from) + 1, to) : ''
  const samples = new Set([...html.matchAll(/id="sample-input-(\d+)"/g)].map((m) => m[1])).size
  const text = body.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim()
  return { title: title.replace(/<[^>]+>/g, '').trim(), labels: [...new Set(labels)], images: (body.match(/<img\b/g) || []).length, samples, found: from >= 0, excerpt: text.slice(0, 700) }
}

/* 제외 사유(없으면 null). 조건: 페이지 없음, 제외 라벨, 그림, 예제가 없거나 6개 이상 */
export function rejectReason(info) {
  if (!info || !info.found) return '문제 페이지를 읽지 못함'
  for (const l of info.labels) if (BAD_LABELS[l]) return BAD_LABELS[l]
  if (info.images > 0) return `그림 ${info.images}개`
  if (info.samples < 1) return '예제 없음'
  if (info.samples > 5) return `예제 ${info.samples}개`
  // 지문 앞 300자에 한글이 없으면 한국어 지문이 아니다(solved.ac 의 %ko 는 번역이 등록된 문제도 포함한다)
  if (!/[가-힣]/.test(String(info.excerpt || '').slice(0, 300))) return '지문이 한국어가 아님'
  return null
}

async function pageInfo(n, cacheDir) {
  const file = path.join(cacheDir, `${n}.json`)
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'))
  const info = await withBojSlot(async () => {
    try {
      const r = await fetch(`https://www.acmicpc.net/problem/${n}`, { headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36' } })
      if (!r.ok) return { found: false, status: r.status, labels: [], images: 0, samples: 0, title: '', excerpt: '' }
      return { ...inspectPage(await r.text()), status: 200 }
    } catch (e) {
      return { found: false, status: String(e && e.message).slice(0, 80), labels: [], images: 0, samples: 0, title: '', excerpt: '' }
    }
  })
  // 읽지 못한 결과는 남기지 않는다(다음 실행에서 다시 받는다)
  if (info.found) writeFileSync(file, `${JSON.stringify(info, null, 1)}\n`, 'utf8')
  return info
}

// 유형의 기대 뷰(주 세트의 같은 유형 문제와 같은 값). 그 밖의 유형 문제는 빈 목록이다
export const TYPE_VIEWS = {
  'impl-sim': ['array2d|array1d'], sorting: ['array1d|map'], 'binary-search': ['array1d|map'], 'parametric-search': ['array1d'], 'two-pointers': ['array1d'],
  'sliding-window': ['array1d'], 'prefix-sum': ['array1d|array2d'], greedy: ['array1d'], 'dp-1d': ['array1d|map'], 'dp-2d': ['array2d|array1d'],
  'dp-knapsack': ['array1d|array2d|map'], 'dp-interval': ['array2d|array1d'], 'grid-search': ['array2d'], 'graph-traversal': ['graph'],
  'shortest-path': ['graph', 'array1d|array2d|map'], mst: ['graph'], 'topo-sort': ['graph', 'array1d'], 'union-find': ['array1d'], 'range-tree': ['array1d|map'],
  stack: ['stack'], 'queue-deque': ['queue'], heap: ['heap'], string: ['array1d'], 'number-theory': ['array1d|map|array2d'], backtracking: ['array1d|array2d|stack'],
}

/*
 * --apply <문제 폴더>: picks.json 의 문제마다 가져온 문제 파일(boj-<번호>.json)에 notes(등급, 태그, 칸)와 expected.views 를 적고,
 * 세트 목록 파일(--set-file)을 쓴다. tags.json({ "<번호>": ["태그 키", ...] })이 picks.json 옆에 있으면 태그를 함께 적는다
 */
function apply(o, out) {
  const picks = JSON.parse(readFileSync(o.picks || path.join(out, 'picks.json'), 'utf8').replace(/^\uFEFF/, ''))
  const tagsFile = path.join(out, 'tags.json')
  const tags = existsSync(tagsFile) ? JSON.parse(readFileSync(tagsFile, 'utf8').replace(/^\uFEFF/, '')) : {}
  // 저장소에 둔 추첨 결과(eval/sets/<판>.picks.json)는 문제마다 tags 를 함께 갖는다
  for (const p of picks) if (Array.isArray(p.tags) && !tags[p.number]) tags[p.number] = p.tags
  // --restore: 문제 파일이 없는 PC 에서 추첨 결과대로 백준에서 다시 가져온다(유형과 난이도별로 ai-eval.mjs --import-boj 를 부른다)
  if (o.restore) {
    const groups = new Map()
    for (const p of picks) {
      const k = `${p.layer === 'typed' ? p.type : 'other'} ${p.slot === 'S' ? 'easy' : 'medium'}`
      if (!groups.has(k)) groups.set(k, [])
      groups.get(k).push(p.number)
    }
    for (const [k, nums] of groups) {
      const [category, tier] = k.split(' ')
      const r = spawnSync(process.execPath, [path.join(path.dirname(fileURLToPath(import.meta.url)), 'ai-eval.mjs'), '--import-boj', nums.join(','), '--category', category, '--tier', tier, '--problems', o.apply], { encoding: 'utf8' })
      const bad = String(r.stdout || '').split('\n').filter((l) => /failed|duplicate|invalid/.test(l)).join('; ')
      console.log(`${k}: ${nums.length} problem(s)${bad ? ` ${bad}` : ''}`)
    }
  }
  const missing = []
  for (const p of picks) {
    const file = path.join(o.apply, `${p.id}.json`)
    if (!existsSync(file)) { missing.push(p.id); continue }
    const j = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
    j.notes = `solved.ac ${p.level}${tags[p.number] ? `, 태그 ${tags[p.number].join(' ')}` : ''}. 검증 세트 칸 ${p.cell}(등급 구간 ${p.band})`
    j.expected = { grade: 'FULL', views: p.layer === 'typed' ? TYPE_VIEWS[p.type] || [] : [] }
    writeFileSync(file, `${JSON.stringify(j, null, 2)}\n`, 'utf8')
  }
  if (o.setFile) {
    const name = path.basename(o.apply)
    const L = [`dir: ${name}`, `# 검증 세트 ${name}: 25개 유형에 드는 문제 50개(유형마다 실버 구간 1, 골드 구간 1)와 그 밖의 유형 10개에서 5문제씩 50개. 추첨 절차는 eval/README.md 의 "검증 세트" 절`]
    let cell = null
    for (const p of picks) {
      if (missing.includes(p.id)) continue
      if (p.type !== cell) { cell = p.type; L.push(`# ${p.layer === 'typed' ? p.type : `other: ${p.type}`}`) }
      L.push(p.id)
    }
    writeFileSync(o.setFile, `${L.join('\n')}\n`, 'utf8')
  }
  console.log(`applied ${picks.length - missing.length} problem file(s)${missing.length ? `, missing: ${missing.join(', ')}` : ''}${o.setFile ? `, set file ${o.setFile}` : ''}`)
}

async function main() {
  const argv = process.argv.slice(2)
  const o = { file: null, out: null, decisions: null, inspect: false, apply: null, setFile: null }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--out') o.out = path.resolve(argv[++i])
    else if (a === '--decisions') o.decisions = path.resolve(argv[++i])
    else if (a === '--inspect') o.inspect = true
    else if (a === '--apply') o.apply = path.resolve(argv[++i])
    else if (a === '--set-file') o.setFile = path.resolve(argv[++i])
    else if (a === '--picks') o.picks = path.resolve(argv[++i])
    else if (a === '--restore') o.restore = true
    else if (!a.startsWith('--')) o.file = path.resolve(a)
  }
  // --picks 로 추첨 결과 파일을 직접 주면 후보 파일 없이 --apply 만 한다
  if (o.apply && o.picks) return apply(o, path.dirname(o.picks))
  if (!o.file) { console.log('usage: node scripts/ai-holdout-pick.mjs <candidates.txt> [--out 폴더] [--decisions 파일.json] [--inspect] | --apply <문제 폴더> [--set-file 파일]'); return }
  if (o.apply) return apply(o, o.out || path.dirname(o.file))
  const out = o.out || path.dirname(o.file)
  const cacheDir = path.join(out, 'boj-cache')
  mkdirSync(cacheDir, { recursive: true })
  const decisions = o.decisions && existsSync(o.decisions) ? JSON.parse(readFileSync(o.decisions, 'utf8').replace(/^\uFEFF/, '')) : {}
  const cells = parseCandidates(readFileSync(o.file, 'utf8').replace(/^\uFEFF/, ''))
  const byKey = new Map(cells.map((c) => [c.key, c]))
  const taken = new Set()
  const picks = []
  const report = []
  const pending = []
  for (const cell of cells) {
    const need = NEED[cell.slot]
    // 실버 구간의 후보에서 뽑지 못하면(검색 결과 0, 후보가 모두 제외됨) 같은 유형의 골드 구간 목록으로 이어 간다
    const lists = cell.slot === 'S' ? [...cell.lists, ...(byKey.get(`${cell.type}:G`) || { lists: [] }).lists] : cell.lists
    const got = []
    const skipped = []
    let stop = false
    for (const list of lists) {
      for (const c of list.cands) {
        if (got.length >= need || stop) break
        if (taken.has(c.id)) { skipped.push([c.id, '다른 칸에서 이미 뽑음']); continue }
        const info = await pageInfo(c.id, cacheDir)
        const why = rejectReason(info)
        if (why) { skipped.push([c.id, why]); continue }
        if (MANUAL.test(cell.key)) {
          // 판정은 칸(dp-1d:S)에 적은 것이 먼저이고, 없으면 유형(dp-1d), 같은 유형의 다른 칸에 적은 것을 쓴다(실버 칸이 골드 목록으로 이어 갈 때)
          const d = [cell.key, cell.type, `${cell.type}:S`, `${cell.type}:G`].map((k) => (decisions[k] || {})[String(c.id)]).find(Boolean)
          if (!d) {
            // 판정이 없는 후보에서 멈춘다. 뒤 후보를 먼저 뽑으면 무작위 순서가 깨진다
            pending.push({ cell: cell.key, id: c.id, title: info.title, excerpt: info.excerpt })
            if (!o.inspect) { stop = true; break }
            continue
          }
          if (d !== 'ok') { skipped.push([c.id, `유형이 칸과 다름: ${d}`]); continue }
        }
        taken.add(c.id)
        got.push({ id: `boj-${c.id}`, number: c.id, cell: cell.key, type: cell.type, layer: cell.slot === 'O' ? 'other' : 'typed', slot: cell.slot, band: list.band, level: LEVELS[c.level] || String(c.level), title: info.title })
      }
    }
    picks.push(...got)
    report.push({ cell: cell.key, need, got, skipped, short: got.length < need })
    console.log(`${cell.key}: ${got.map((g) => `${g.number}(${g.level})`).join(', ') || '-'}${got.length < need ? `  SHORT ${got.length}/${need}` : ''}${skipped.length ? `  skipped ${skipped.length}` : ''}`)
  }
  writeFileSync(path.join(out, 'picks.json'), `${JSON.stringify(picks, null, 1)}\n`, 'utf8')
  const L = ['# 검증 세트 추첨 결과', '', `고른 문제 ${picks.length}개. 후보 파일 ${path.basename(o.file)}.`, '', '| 칸 | 고른 문제(등급) | 건너뛴 후보와 사유 |', '| --- | --- | --- |']
  for (const r of report) L.push(`| ${r.cell} | ${r.got.map((g) => `${g.number}(${g.level}, ${g.band})`).join(', ') || '-'}${r.short ? ` 부족 ${r.got.length}/${r.need}` : ''} | ${r.skipped.map(([id, why]) => `${id}: ${why}`).join('; ') || '-'} |`)
  writeFileSync(path.join(out, 'picks.md'), `${L.join('\n')}\n`, 'utf8')
  if (pending.length) {
    writeFileSync(path.join(out, 'pending.json'), `${JSON.stringify(pending, null, 1)}\n`, 'utf8')
    console.log(`needs a decision: ${pending.map((p) => `${p.cell} ${p.id}`).join(', ')} (${path.join(out, 'pending.json')})`)
  }
  const short = report.filter((r) => r.short).map((r) => r.cell)
  console.log(`picked ${picks.length}${short.length ? `, short cells: ${short.join(', ')}` : ''}`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(e.message); process.exit(1) })

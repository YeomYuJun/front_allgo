// 평가 실행의 일부 행을 다시 돌린 결과로 바꾼다. 실행 도중 PC 절전이나 네트워크 단절로 infra 실패(ended.error, harness-error)가 난 행만
// --only 로 다시 돌린 뒤, 그 행과 재생 봉투를 원래 결과 폴더에 넣는 데 쓴다. Claude API 를 부르지 않는다.
// 사용: node scripts/ai-merge-rows.mjs <원래 결과 폴더> <다시 돌린 결과 폴더>
// 원래 폴더의 results.json 은 results.before-merge.json 으로 남기고, meta.merged 에 가져온 폴더와 문제 id 를 적는다.
// report.md 와 metrics.json 은 다시 쓰지 않는다. 지표는 ai-scorecard.mjs 나 ai-eval.mjs --rescore 로 다시 센다.

import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const readJson = (f) => JSON.parse(readFileSync(f, 'utf8').replace(/^\uFEFF/, ''))

/* base 의 행 가운데 redo 에 같은 id 가 있는 행을 redo 의 행으로 바꾼다. 반환: { rows, ids } */
export function mergeRows(baseRows, redoRows) {
  const byId = new Map(redoRows.map((r) => [r.id, r]))
  const ids = []
  const rows = baseRows.map((r) => {
    if (!byId.has(r.id)) return r
    ids.push(r.id)
    return byId.get(r.id)
  })
  return { rows, ids }
}

function main() {
  const [baseDir, redoDir] = process.argv.slice(2).map((p) => path.resolve(p))
  if (!baseDir || !redoDir) { console.log('usage: node scripts/ai-merge-rows.mjs <원래 결과 폴더> <다시 돌린 결과 폴더>'); return }
  const baseFile = path.join(baseDir, 'results.json')
  const base = readJson(baseFile)
  const redo = readJson(path.join(redoDir, 'results.json'))
  const cfg = base.configs[0]
  const rcfg = redo.configs[0]
  const { rows, ids } = mergeRows(cfg.rows, rcfg.rows)
  if (!ids.length) { console.log('no row to merge'); return }
  const keep = path.join(baseDir, 'results.before-merge.json')
  if (!existsSync(keep)) copyFileSync(baseFile, keep)
  cfg.rows = rows
  base.meta.merged = [...(base.meta.merged || []), { from: path.basename(redoDir), at: redo.meta.startedAt, ids }]
  writeFileSync(baseFile, JSON.stringify(base, null, 2), 'utf8')
  const label = (c) => String(c.label || 'baseline').replace(/[^\w.-]+/g, '_')
  const to = path.join(baseDir, label(cfg), 'envelopes')
  mkdirSync(to, { recursive: true })
  let envs = 0
  for (const id of ids) {
    const f = path.join(redoDir, label(rcfg), 'envelopes', `${id}.json`)
    if (existsSync(f)) { copyFileSync(f, path.join(to, `${id}.json`)); envs++ }
  }
  console.log(`merged ${ids.length} row(s) and ${envs} envelope(s) from ${redoDir} into ${baseDir}`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()

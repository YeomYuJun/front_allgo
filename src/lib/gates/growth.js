// 실측 증가 곡선. 풀이 코드의 반복문 본문과 함수 본문 첫머리에 횟수 증가 문장을 넣은 사본을 만들고,
// irGen.generate 의 scale 을 바꿔 만든 입력으로 sandbox 에서 실행해 입력 크기별 횟수를 잰다.
// 가로축은 생성된 입력의 실제 개수 변수 값이다(generate 는 상한을 비율로만 줄이기 때문이다).

import { parseJs } from './solutionGate.js'
import { generate, validate, countVars, IrError } from '../irGen.js'

export const COUNTER = '__agmC'
export const GROWTH_SCALES = [0.00001, 0.00003, 0.0001, 0.0003, 0.001, 0.003, 0.01, 0.03, 0.1, 0.3, 1]
export const GROWTH_TIMEOUT_MS = 3000
// 한 점의 총 횟수가 이 값을 넘으면 다음 크기로 가지 않는다
export const MAX_TOTAL = 2e8
// 점이 ENOUGH 개 이상이고 최근 점들의 기울기가 STEADY 안에서만 변하면 더 큰 크기를 재지 않는다
export const ENOUGH = 6
export const STEADY = 0.05
// 기울기는 큰 쪽의 점 FIT 개로 구한다. 작은 입력에서는 고정 비용이 섞여 기울기가 낮게 나온다
const FIT = 4

const LOOPS = new Set(['ForStatement', 'ForInStatement', 'ForOfStatement', 'WhileStatement', 'DoWhileStatement'])
const FUNCS = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'])

/* 본문 하나에 넣을 편집. 블록이면 첫머리에 넣고, 아니면 블록(화살표 함수의 식 본문은 쉼표 식)으로 감싼다 */
function editsFor(body, field, isArrowExpr) {
  const inc = `${COUNTER}.${field}++`
  if (isArrowExpr) return [{ pos: body.start, text: `(${inc}, ` }, { pos: body.end, text: ')' }]
  if (body.type === 'BlockStatement') return [{ pos: body.start + 1, text: ` ${inc};` }]
  return [{ pos: body.start, text: `{ ${inc}; ` }, { pos: body.end, text: ' }' }]
}

/*
 * 횟수 증가 문장을 넣은 사본. 반환: { code, loops, funcs } 또는 null(파싱 실패, 이름 충돌).
 * loops, funcs 는 넣은 자리 수다. loops 는 반복 본문 실행 횟수, calls 는 함수 호출 횟수를 센다.
 */
export function countCode(source) {
  const src = String(source || '')
  if (src.includes(COUNTER)) return null
  let ast
  try { ast = parseJs(src, true) } catch { return null }
  const edits = []
  let loops = 0, funcs = 0
  const visit = (node) => {
    if (!node || typeof node.type !== 'string') return
    if (LOOPS.has(node.type) && node.body) { edits.push(...editsFor(node.body, 'loops', false)); loops++ }
    if (FUNCS.has(node.type) && node.body) {
      edits.push(...editsFor(node.body, 'calls', node.type === 'ArrowFunctionExpression' && node.expression))
      funcs++
    }
    for (const k of Object.keys(node)) {
      if (k === 'loc') continue
      const v = node[k]
      if (Array.isArray(v)) v.forEach(visit)
      else if (v && typeof v.type === 'string') visit(v)
    }
  }
  visit(ast)
  // 뒤에서부터 넣어 앞 위치가 밀리지 않게 한다. 같은 위치는 넣은 순서를 지킨다
  const ordered = edits.map((e, i) => ({ ...e, i })).sort((a, b) => b.pos - a.pos || b.i - a.i)
  let out = src
  for (const e of ordered) out = out.slice(0, e.pos) + e.text + out.slice(e.pos)
  try { parseJs(out, true) } catch { return null }
  return { code: out, loops, funcs }
}

/* sandbox prelude: 횟수 객체를 전역으로 주고 실행 뒤 { loops, calls } 를 extra 로 돌려준다 */
export function countPrelude() {
  return `const ${COUNTER} = { loops: 0, calls: 0 };\nreturn { globals: { ${COUNTER} }, collect: () => ({ loops: ${COUNTER}.loops, calls: ${COUNTER}.calls }) };`
}

/* 점들에서 가로축 변수: 개수 변수 중 가장 큰 값까지 간 것. 없으면 null */
export function primaryVar(points) {
  let best = null, bestVal = -1
  for (const p of points) {
    for (const [name, v] of Object.entries(p.sizes || {})) if (v > bestVal) { best = name; bestVal = v }
  }
  return best
}

/* 로그-로그 최소제곱 기울기(횟수 ~ n^k 의 k). 서로 다른 n 이 둘 미만이면 null */
export function fitExponent(points) {
  const pts = points.filter((p) => p.n > 1 && p.total > 0)
  if (new Set(pts.map((p) => p.n)).size < 2) return null
  const xs = pts.map((p) => Math.log(p.n)), ys = pts.map((p) => Math.log(p.total))
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length
  const my = ys.reduce((a, b) => a + b, 0) / ys.length
  let num = 0, den = 0
  for (let i = 0; i < xs.length; i++) { num += (xs[i] - mx) * (ys[i] - my); den += (xs[i] - mx) ** 2 }
  return den ? num / den : null
}

/* 점마다 가로값 n 을 채우고 작은 것부터 늘어놓는다. 반환: { name, points, exponent } */
function settle(points) {
  const name = primaryVar(points)
  const usable = points.map((p) => ({ ...p, n: name && p.sizes[name] !== undefined ? p.sizes[name] : null })).filter((p) => p.n !== null).sort((a, b) => a.n - b.n)
  return { name, points: usable, exponent: fitExponent(usable.slice(-FIT)) }
}

/* 마지막 점을 더해도 기울기가 거의 그대로인가 */
function steady(points) {
  const { points: ps } = settle(points)
  if (ps.length < ENOUGH) return false
  const now = fitExponent(ps.slice(-FIT)), before = fitExponent(ps.slice(-FIT - 1, -1))
  return now !== null && before !== null && Math.abs(now - before) < STEADY
}

/*
 * 크기별 횟수 측정. run(lang, { code, stdin, timeoutMs, seed, prelude }) 는 sandbox 실행 함수다.
 * 반환: { ok, points: [{ scale, n, sizes, loops, calls, total, timeMs }], name, exponent, stopped, error }
 * stopped: 'enough' | 'timeout' | 'limit' | 'generate' | 'run' | 'output' | null(끝까지 감).
 * 도중에 실패해도 그때까지의 점을 돌려준다. 점이 둘 이상이면 ok 이고, 둘 미만이면 ok 는 false 이고 error 가 있다.
 */
export async function measureGrowth({
  ir, code, run, seed = 'growth', scales = GROWTH_SCALES, timeoutMs = GROWTH_TIMEOUT_MS, onPoint = () => {},
}) {
  const counted = countCode(code)
  if (!counted) return { ok: false, points: [], name: null, exponent: null, stopped: null, error: { kind: 'instrument' } }
  const names = [...countVars(ir)]
  const prelude = countPrelude()
  const points = []
  let stopped = null, error = null
  const seen = new Set()
  for (let i = 0; i < scales.length; i++) {
    let input
    try {
      input = generate(ir, `${seed}:${i}`, scales[i], { counts: 'max' })
    } catch (e) {
      if (e instanceof IrError) { stopped = 'generate'; break }
      throw e
    }
    const v = validate(ir, input)
    const sizes = {}
    for (const name of names) if (v.ok && v.maxSeen[name] !== undefined) sizes[name] = Number(v.maxSeen[name])
    const key = JSON.stringify(sizes)
    // 상한 하한(SCALE_FLOOR) 때문에 같은 크기가 다시 나오면 건너뛴다
    if (seen.has(key)) continue
    seen.add(key)
    const plain = await run('js', { code, stdin: input, timeoutMs, seed })
    if (plain.status === 'timeout') { stopped = 'timeout'; break }
    if (plain.status !== 'ok') { stopped = 'run'; error = { kind: 'run', scale: scales[i], status: plain.status }; break }
    const r = await run('js', { code: counted.code, stdin: input, timeoutMs, seed, prelude })
    if (r.status === 'timeout') { stopped = 'timeout'; break }
    if (r.status !== 'ok' || !r.extra || r.stdout !== plain.stdout) {
      stopped = 'output'
      error = { kind: 'output', scale: scales[i], status: r.status }
      break
    }
    const p = { scale: scales[i], n: null, sizes, loops: r.extra.loops, calls: r.extra.calls, total: r.extra.loops + r.extra.calls, timeMs: plain.timeMs ?? null }
    points.push(p)
    onPoint(p)
    if (p.total > MAX_TOTAL) { stopped = 'limit'; break }
    if (i < scales.length - 1 && steady(points)) { stopped = 'enough'; break }
  }
  const r = settle(points), ok = !error || r.points.length > 1
  return { ok, ...r, stopped, error: ok ? null : error }
}

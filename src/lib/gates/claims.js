// 불변식(claims) 검사와 집계. 식은 rec 이름과 값을 읽기만 하는 전역만 식별자로 쓰는 순수 식이다.
// 평가는 sandbox Worker 안의 추적 런타임(createTracer 의 opts.claims)이 rec 프레임마다 한다.
// 예제와 무작위 입력에서 한 번이라도 거짓이거나 한 번도 평가되지 않은 식은 버린다.

import { parseExpressionAt } from 'acorn'
import { checkPure } from '@allgomath/scenekit/trace/insert.js'
import { LIMITS } from '@allgomath/scenekit/trace/schema.js'
import { generate, STRESS_LADDER, IrError } from '../irGen.js'
import { tracerPrelude } from './traceGate.js'
import { EXAMPLE_TIMEOUT_MS } from './solutionGate.js'

export const MAX_CLAIMS = 6
export const MAX_CLAIM_CHARS = 200
export const RANDOM_INPUTS = 30
const GEN_TRIES = 4
const PARSE_OPTS = { ecmaVersion: 'latest' }

// rec 이름이 아니어도 쓸 수 있는 식별자(값을 읽기만 하는 전역)
export const CLAIM_GLOBALS = new Set([
  'Math', 'Number', 'String', 'Array', 'Object', 'JSON', 'Boolean', 'BigInt',
  'parseInt', 'parseFloat', 'isNaN', 'isFinite', 'Infinity', 'NaN', 'undefined',
])

function bad(code, message) { return { ok: false, code, message } }

/* AST 의 자유 식별자를 모은다. 멤버 이름, 객체 키, 콜백 매개변수는 빼고 모은다 */
function freeNames(node, locals, out) {
  if (!node || typeof node.type !== 'string') return
  switch (node.type) {
    case 'Identifier':
      if (!locals.has(node.name)) out.add(node.name)
      return
    case 'MemberExpression':
      freeNames(node.object, locals, out)
      if (node.computed) freeNames(node.property, locals, out)
      return
    case 'Property':
      if (node.computed) freeNames(node.key, locals, out)
      freeNames(node.value, locals, out)
      return
    case 'ArrowFunctionExpression':
    case 'FunctionExpression': {
      const inner = new Set(locals)
      for (const p of node.params) if (p.type === 'Identifier') inner.add(p.name)
      freeNames(node.body, inner, out)
      return
    }
    default:
      for (const key of Object.keys(node)) {
        if (key === 'loc' || key === 'start' || key === 'end') continue
        const v = node[key]
        if (Array.isArray(v)) v.forEach((x) => freeNames(x, locals, out))
        else if (v && typeof v.type === 'string') freeNames(v, locals, out)
      }
  }
}

/*
 * 식 하나를 검사한다. recNames: 삽입 목록의 rec 이름 집합.
 * 반환: { ok: true, names }(식이 참조한 rec 이름) 또는 { ok: false, code, message }.
 * code: CLAIM_FORM(형식), CLAIM_IMPURE(값을 바꾸거나 허용하지 않는 호출), CLAIM_NAME(rec 이름이 아닌 식별자)
 */
export function checkClaim(expr, recNames) {
  if (typeof expr !== 'string' || !expr.trim()) return bad('CLAIM_FORM', 'claim expr must be a non-empty string')
  if (expr.length > MAX_CLAIM_CHARS) return bad('CLAIM_FORM', `claim expr is longer than ${MAX_CLAIM_CHARS} characters`)
  if (/[\n\r\u2028\u2029]/.test(expr)) return bad('CLAIM_FORM', 'claim expr must be a single line')
  const src = expr.trim()
  let ast
  try { ast = parseExpressionAt(src, 0, PARSE_OPTS) } catch (e) { return bad('CLAIM_FORM', `claim expr does not parse: ${e.message}`) }
  if (ast.end !== src.length) return bad('CLAIM_FORM', 'claim expr must be exactly one expression')
  // 값 순수성은 삽입 인자와 같은 규칙(insert.js 의 checkPure)으로 검사한다
  try {
    checkPure(ast, 'claim')
  } catch (e) {
    return bad(e && e.code === 'IMPURE_ARG' ? 'CLAIM_IMPURE' : 'CLAIM_FORM', String(e && e.message ? e.message : e))
  }
  const free = new Set()
  freeNames(ast, new Set(), free)
  const known = recNames instanceof Set ? recNames : new Set(recNames || [])
  const names = []
  for (const n of free) {
    if (known.has(n)) names.push(n)
    else if (!CLAIM_GLOBALS.has(n)) return bad('CLAIM_NAME', `claim uses '${n}', which is not a recorded name`)
  }
  if (!names.length) return bad('CLAIM_NAME', 'claim uses no recorded name')
  return { ok: true, names }
}

/*
 * 구성의 claims 를 검사해 평가할 것과 버릴 것으로 나눈다. 앞에서 MAX_CLAIMS 개만 본다.
 * 반환: { checked: [{ index, expr, text, names }], rejected: [{ index, expr, text, code, message }] }
 */
export function prepareClaims(claims, recNames) {
  const checked = []
  const rejected = []
  const list = Array.isArray(claims) ? claims.slice(0, MAX_CLAIMS) : []
  list.forEach((c, index) => {
    const expr = c && c.expr
    const text = c && typeof c.text === 'string' ? c.text.slice(0, MAX_CLAIM_CHARS) : ''
    const r = text ? checkClaim(expr, recNames) : bad('CLAIM_FORM', 'claim text must be a non-empty string')
    if (r.ok) checked.push({ index, expr: expr.trim(), text, names: r.names })
    else rejected.push({ index, expr: typeof expr === 'string' ? expr : '', text, code: r.code, message: r.message })
  })
  return { checked, rejected }
}

/* 추적 런타임에 넘길 식 목록 */
export function runtimeClaims(checked) {
  return checked.map((c) => ({ expr: c.expr, names: c.names }))
}

/*
 * 실행마다의 meta.claims(checked 와 같은 순서)를 합친다.
 * 반환: checked 와 같은 순서로 { checked: 평가한 프레임 수 합, failed, first: { run, frame, line } | null, error }
 */
export function mergeClaimRuns(count, runs) {
  const out = Array.from({ length: count }, () => ({ checked: 0, failed: false, first: null, error: null }))
  runs.forEach((list, run) => {
    if (!Array.isArray(list)) return
    for (let i = 0; i < count; i++) {
      const r = list[i]
      if (!r) continue
      out[i].checked += Number.isInteger(r.checked) ? r.checked : 0
      if (r.failed && !out[i].failed) {
        out[i].failed = true
        out[i].first = { run, frame: r.first ? r.first.frame : null, line: r.first ? r.first.line : null }
        out[i].error = r.error || null
      }
    }
  })
  return out
}

/*
 * 남길 것과 버릴 것을 정한다. inputs: { examples, random }(검사한 입력 수).
 * 반환: { kept: [{ expr, text, checked }], dropped: [{ expr, text, reason, detail }], inputs }
 * reason: 'invalid'(식 검사 위반), 'false'(거짓 또는 평가 예외), 'unchecked'(한 번도 평가되지 않음)
 */
export function summarizeClaims({ checked, rejected }, merged, inputs) {
  const kept = []
  const dropped = rejected.map((r) => ({ index: r.index, expr: r.expr, text: r.text, reason: 'invalid', detail: { code: r.code, message: r.message } }))
  checked.forEach((c, i) => {
    const m = merged[i] || { checked: 0, failed: false }
    if (m.failed) dropped.push({ index: c.index, expr: c.expr, text: c.text, reason: 'false', detail: { first: m.first, error: m.error } })
    else if (!m.checked) dropped.push({ index: c.index, expr: c.expr, text: c.text, reason: 'unchecked', detail: null })
    else kept.push({ index: c.index, expr: c.expr, text: c.text, checked: m.checked })
  })
  dropped.sort((a, b) => a.index - b.index)
  return { kept, dropped, inputs }
}

/* 무작위 입력 count 개. 작은 크기(STRESS_LADDER)를 돌려 쓰고, 생성에 실패한 시드는 바꿔 다시 만든다 */
export function claimInputs(ir, seed, count = RANDOM_INPUTS) {
  const out = []
  if (!ir) return out
  for (let i = 0; i < count; i++) {
    const scale = STRESS_LADDER[i % STRESS_LADDER.length]
    for (let t = 0; t < GEN_TRIES; t++) {
      try {
        out.push(generate(ir, t ? `${seed}:${i}:t${t}` : `${seed}:${i}`, scale))
        break
      } catch (e) {
        if (!(e instanceof IrError)) throw e
      }
    }
  }
  return out
}

/*
 * 계측 코드를 입력마다 식을 실은 추적 런타임으로 실행해 meta.claims 를 모은다.
 * 실행 상태, 위반, 시간 초과는 판정에 쓰지 않는다. 봉투를 돌려주지 않은 실행은 결과 없이 센다.
 * 반환: 입력 순서대로 meta.claims 또는 null
 */
export async function runClaims({ code, checked, inputs, run, seed, maxFrames = LIMITS.maxFrames, onProgress = () => {} }) {
  const out = []
  if (!checked.length) return out
  const claims = runtimeClaims(checked)
  for (let i = 0; i < inputs.length; i++) {
    onProgress({ done: i, total: inputs.length })
    const prelude = tracerPrelude({ maxFrames, sample: i, claims })
    let r = null
    try { r = await run('js', { code, stdin: inputs[i], timeoutMs: EXAMPLE_TIMEOUT_MS, seed, prelude }) } catch { r = null }
    const env = r && r.extra && !r.extra.collectError ? r.extra : null
    out.push(env && env.meta && Array.isArray(env.meta.claims) ? env.meta.claims : null)
  }
  onProgress({ done: inputs.length, total: inputs.length })
  return out
}

/*
 * 예제와 무작위 입력으로 식을 검사한다. ir 가 없으면 예제만 검사한다.
 * 반환: summarizeClaims 의 결과
 */
export async function checkClaims({ claims, recNames, code, examples = [], ir = null, run, seed = 'claims', maxFrames, onProgress }) {
  const prepared = prepareClaims(claims, recNames)
  const exampleInputs = examples.map((e) => e.input)
  const randomInputs = prepared.checked.length ? claimInputs(ir, `${seed}:R`) : []
  const runs = await runClaims({ code, checked: prepared.checked, inputs: [...exampleInputs, ...randomInputs], run, seed, maxFrames, onProgress })
  const merged = mergeClaimRuns(prepared.checked.length, runs)
  // 검사한 입력 수는 결과를 돌려준 실행만 센다
  const done = (list) => list.filter(Boolean).length
  const n = exampleInputs.length
  return summarizeClaims(prepared, merged, { examples: done(runs.slice(0, n)), random: done(runs.slice(n)) })
}

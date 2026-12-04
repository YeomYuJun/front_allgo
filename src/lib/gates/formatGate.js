// 게이트 A: IR(agm-ir/1)의 스키마, 예제 수용, 생성 가능, 출력 줄 수를 검사한다.
// 결과: { ok, checks: [{ check, ok, detail }], failed, repair }
// repair 는 재분석 호출에 붙일 실패 예제와 파서 오류 위치다.

import { validate, generate, evalExpr, parseExpr, parseArrayLen, parseMultiTest, STRESS_LADDER, IrError } from '../irGen.js'

// limits.timeMs, limits.memoryMb 가 null 일 때 쓰는 값
export const DEFAULT_LIMITS = { timeMs: 2000, memoryMb: 512 }

const JUDGE = ['exact', 'token', 'float', 'special']
const VAR_TYPES = ['int', 'real', 'string', 'char']
const STRUCT = ['none', 'tree', 'connected_graph', 'dag', 'permutation', 'distinct', 'sorted', 'grid', 'string']
const TIERS = ['bronze', 'silver', 'gold', 'platinum', 'diamond']
const NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/

const isObj = (x) => x != null && typeof x === 'object' && !Array.isArray(x)
const isStr = (x) => typeof x === 'string'
const isNum = (x) => typeof x === 'number' && Number.isFinite(x)
const isBound = (x) => isNum(x) || (isStr(x) && x.trim() !== '')
// vars[].min, max 식 문자열의 최대 길이
const EXPR_MAX = 40
const CHECK_TIMEOUT_MS = 4000
const CHECK_BATCH = 50

// ---------- 입력 조건 검사(IR 의 constraintCheck) ----------

// check(input) 을 입력 여러 개에 한 번에 돌려 true/false 배열을 출력하는 프로그램
export function constraintProgram(src, inputs) {
  return `${src}\n;(function () {\n` +
    `var f = typeof check === 'function' ? check : null;\n` +
    `if (!f) throw new Error('check is not defined');\n` +
    `var xs = ${JSON.stringify(inputs.map(String))};\n` +
    `var out = [];\n` +
    `for (var i = 0; i < xs.length; i++) { var ok = false; try { ok = f(xs[i]) === true } catch (e) { ok = false } out.push(ok) }\n` +
    `console.log(JSON.stringify(out));\n})();\n`
}

/* 입력마다 check 결과. 반환 { ok, results: boolean[] } 또는 { ok: false, error }(구문 오류, 정의 없음, 시간 초과) */
export async function runConstraintInputs(run, src, inputs, timeoutMs = CHECK_TIMEOUT_MS) {
  const results = []
  for (let i = 0; i < inputs.length; i += CHECK_BATCH) {
    const part = inputs.slice(i, i + CHECK_BATCH)
    const r = await run('js', { code: constraintProgram(src, part), stdin: '', timeoutMs })
    if (r.status !== 'ok') return { ok: false, error: { status: r.status, message: r.error || null } }
    let got
    try { got = JSON.parse(String(r.stdout).trim().split('\n').pop()) } catch { got = null }
    if (!Array.isArray(got) || got.length !== part.length) return { ok: false, error: { status: 'bad-output', message: 'check did not return a result for every input' } }
    results.push(...got.map((x) => x === true))
  }
  return { ok: true, results }
}

export function constraintSource(ir) {
  return ir && isStr(ir.constraintCheck) && ir.constraintCheck.trim() ? ir.constraintCheck : null
}

/*
 * 게이트 A 의 입력 조건 검사. 예제 전부가 check 를 통과해야 한다. constraintCheck 가 없으면 건너뛴다.
 * 결과: { ok, checks, failed, repair } (runFormatGate 와 같은 모양). 실패하면 재분석에 repair 를 붙인다.
 */
export async function runConstraintCheck(ir, examples, run) {
  const src = constraintSource(ir)
  if (!src) return { ok: true, checks: [{ check: 'constraintCheck', ok: true, detail: { skipped: true } }], failed: null, repair: null }
  const r = await runConstraintInputs(run, src, examples.map((e) => e.input))
  const failedAt = r.ok ? r.results.map((x, i) => (x ? -1 : i)).filter((i) => i >= 0) : null
  if (r.ok && !failedAt.length) return { ok: true, checks: [{ check: 'constraintCheck', ok: true, detail: { examples: examples.length } }], failed: null, repair: null }
  const detail = r.ok
    ? { message: 'constraintCheck returned false for these examples, but every example satisfies the input conditions', examples: failedAt }
    : { message: 'constraintCheck could not run', ...r.error }
  return { ok: false, checks: [{ check: 'constraintCheck', ok: false, detail }], failed: 'constraintCheck', repair: { check: 'constraintCheck', detail } }
}

function checkExpr(src, known, path, errs) {
  if (isNum(src)) return
  if (!isStr(src)) { errs.push(`${path}: expression must be a number or string`); return }
  if (/^[+-]?\d+(\.\d+)?(e[+-]?\d+)?$/i.test(src.trim())) return
  try {
    const walk = (n) => {
      if (n.k === 'id' && !known.has(n.v)) errs.push(`${path}: unknown variable ${n.v}`)
      if (n.a) walk(n.a)
      if (n.b) walk(n.b)
    }
    walk(parseExpr(src))
  } catch (e) {
    errs.push(`${path}: ${e.message}`)
  }
}

function checkItems(items, names, path, errs) {
  if (!Array.isArray(items)) { errs.push(`${path}: must be an array`); return }
  items.forEach((it, i) => {
    const p = `${path}[${i}]`
    if (!isObj(it)) { errs.push(`${p}: must be an object`); return }
    if (Array.isArray(it.line)) {
      if (!it.line.length) errs.push(`${p}.line: empty`)
      it.line.forEach((tok, j) => {
        if (isStr(tok)) { if (!names.has(tok)) errs.push(`${p}.line[${j}]: unknown variable ${tok}`) }
        else if (isObj(tok) && isStr(tok.array)) {
          const tp = `${p}.line[${j}]`
          if (!names.has(tok.array)) errs.push(`${tp}.array: unknown variable ${tok.array}`)
          // len 은 식, until(끝 표시, 최대 개수), bracket(개수), rest(최대 개수) 중 하나. rest 는 줄의 마지막 토큰에만
          if (tok.len == null) errs.push(`${tp}.len: missing`)
          else {
            let spec = null
            try { spec = parseArrayLen(tok.len) } catch (e) { errs.push(`${tp}.len: ${e.message}`) }
            if (spec) checkExpr(spec.expr, names, `${tp}.len`, errs)
            if (spec && spec.kind === 'rest' && j !== it.line.length - 1) errs.push(`${tp}.len: rest(max) must be the last token of its line`)
          }
        } else errs.push(`${p}.line[${j}]: must be a variable name or { array, len }`)
      })
    } else if (it.repeat != null) {
      checkExpr(it.repeat, names, `${p}.repeat`, errs)
      checkItems(it.body, names, `${p}.body`, errs)
    } else errs.push(`${p}: must have line or repeat`)
  })
}

// agm-ir/1 구조 검사. 위반 문장 배열을 돌려준다(빈 배열이면 통과).
export function checkIrSchema(ir) {
  const errs = []
  if (!isObj(ir)) return ['ir: must be an object']
  if (ir.schema !== 'agm-ir/1') errs.push('schema: must be "agm-ir/1"')
  if (!isObj(ir.screen)) errs.push('screen: must be an object')
  else for (const k of ['isProblem', 'interactive', 'missingContent']) if (typeof ir.screen[k] !== 'boolean') errs.push(`screen.${k}: must be boolean`)
  // 지문에 제한이 없으면 null 이고, 게이트는 DEFAULT_LIMITS 를 쓴다
  const limitOk = (v) => v === null || (isNum(v) && v > 0)
  if (!isObj(ir.limits) || !limitOk(ir.limits.timeMs) || !limitOk(ir.limits.memoryMb)) errs.push('limits: timeMs and memoryMb must be positive numbers or null')
  if (!isObj(ir.judge) || !JUDGE.includes(ir.judge.type)) errs.push(`judge.type: must be one of ${JUDGE.join(', ')}`)
  else if (ir.judge.type === 'float' && !(isNum(ir.judge.floatAbs) || isNum(ir.judge.floatRel))) errs.push('judge: float needs floatAbs or floatRel')

  const names = new Set()
  if (!Array.isArray(ir.vars)) errs.push('vars: must be an array')
  else ir.vars.forEach((v, i) => {
    const p = `vars[${i}]`
    if (!isObj(v) || !isStr(v.name) || !NAME_RE.test(v.name)) { errs.push(`${p}.name: must be an identifier`); return }
    if (names.has(v.name)) errs.push(`${p}.name: duplicate ${v.name}`)
    names.add(v.name)
    if (!VAR_TYPES.includes(v.type)) errs.push(`${p}.type: must be one of ${VAR_TYPES.join(', ')}`)
    if (v.type !== 'char' && (!isBound(v.min) || !isBound(v.max))) errs.push(`${p}: min and max are required`)
    if (v.charset != null && !isStr(v.charset)) errs.push(`${p}.charset: must be a string or null`)
    for (const k of ['min', 'max']) if (isStr(v[k]) && v[k].length > EXPR_MAX) errs.push(`${p}.${k}: expression longer than ${EXPR_MAX} characters`)
  })
  if (ir.constraintCheck != null && !(isStr(ir.constraintCheck) && ir.constraintCheck.trim())) errs.push('constraintCheck: must be JavaScript source or null')
  if (Array.isArray(ir.vars)) {
    ir.vars.forEach((v, i) => {
      if (!isObj(v)) return
      if (v.min != null) checkExpr(v.min, names, `vars[${i}].min`, errs)
      if (v.max != null) checkExpr(v.max, names, `vars[${i}].max`, errs)
    })
  }
  checkItems(ir.input, names, 'input', errs)
  if (ir.multiTest != null) {
    // 테스트 수 변수 이름, 또는 끝 줄 방식 "until(0 0)"
    let multi = null
    try { multi = isObj(ir.multiTest) ? parseMultiTest(ir) : null } catch (e) { errs.push(e.message) }
    if (!multi || (multi.kind === 'count' && !names.has(multi.countVar))) {
      if (!errs.some((x) => x.startsWith('multiTest'))) errs.push('multiTest.countVar: must name a variable or be until(<end line tokens>)')
    }
  }
  if (!isObj(ir.structure) || !STRUCT.includes(ir.structure.kind)) errs.push(`structure.kind: must be one of ${STRUCT.join(', ')}`)
  if (!Array.isArray(ir.unmodeledConstraints) || !ir.unmodeledConstraints.every(isStr)) errs.push('unmodeledConstraints: must be an array of strings')
  if (!isObj(ir.output)) errs.push('output: must be an object')
  else {
    if (!isStr(ir.output.summary)) errs.push('output.summary: must be a string')
    if (!(isStr(ir.output.lines) || isNum(ir.output.lines))) errs.push('output.lines: must be a string or number')
    if (!(isStr(ir.output.maxAbs) || isNum(ir.output.maxAbs))) errs.push('output.maxAbs: must be a string or number')
  }
  if (!isStr(ir.restatement)) errs.push('restatement: must be a string')
  if (!Array.isArray(ir.ambiguities)) errs.push('ambiguities: must be an array')
  if (!isObj(ir.difficulty) || !TIERS.includes(ir.difficulty.tier)) errs.push(`difficulty.tier: must be one of ${TIERS.join(', ')}`)
  if (!Array.isArray(ir.tags)) errs.push('tags: must be an array')
  return errs
}

function outputLineCount(text) {
  const lines = String(text == null ? '' : text).replace(/\r\n?/g, '\n').split('\n')
  while (lines.length && lines[lines.length - 1].trim() === '') lines.pop()
  return lines.length
}

// output.lines 가 기대하는 줄 수. 'var' 이거나 계산할 수 없으면 null.
export function expectedLines(ir, values) {
  const l = ir.output && ir.output.lines
  if (l == null || l === 'var') return null
  try { return Number(evalExpr(l, values || {})) } catch { return null }
}

/* 처음으로 읽지 못한 예제 { example, error, input }. 모두 읽었거나 판독 중 예외가 나면 null */
export function firstExampleFailure(ir, examples) {
  for (let i = 0; i < (examples || []).length; i++) {
    let r
    try { r = validate(ir, examples[i].input) } catch { return null }
    if (!r.ok) return { example: i, error: r.error, input: examples[i].input }
  }
  return null
}

// examples: [{ input, output }]. seed 는 생성 검사의 시드 접두어.
export function runFormatGate(ir, examples, { seed = 'gateA', generateCount = 10 } = {}) {
  const checks = []
  const done = (failed, repair) => ({ ok: !failed, checks, failed: failed || null, repair: repair || null })

  const schemaErrs = checkIrSchema(ir)
  checks.push({ check: 'schema', ok: schemaErrs.length === 0, detail: schemaErrs })
  if (schemaErrs.length) {
    // 스키마 위반이 있어도 예외 없이 읽을 수 있으면 예제 읽기 실패도 함께 싣는다(재분석 1회에 두 실패를 알린다)
    const ex = firstExampleFailure(ir, examples)
    return done('schema', ex ? { schema: schemaErrs, examples: ex } : { schema: schemaErrs })
  }

  const parsed = []
  for (let i = 0; i < (examples || []).length; i++) {
    const r = validate(ir, examples[i].input)
    if (!r.ok) {
      checks.push({ check: 'examples', ok: false, detail: { example: i, ...r.error } })
      return done('examples', { example: i, input: examples[i].input, error: r.error })
    }
    parsed.push(r.values)
  }
  checks.push({ check: 'examples', ok: true, detail: { count: parsed.length } })

  for (let i = 0; i < generateCount; i++) {
    const scale = STRESS_LADDER[i % STRESS_LADDER.length]
    let text
    try {
      text = generate(ir, `${seed}:${i}`, scale)
    } catch (e) {
      const msg = e instanceof IrError ? `${e.code}: ${e.message}` : String(e && e.message)
      checks.push({ check: 'generate', ok: false, detail: { index: i, scale, message: msg } })
      return done('generate', { generate: msg })
    }
    const r = validate(ir, text)
    if (!r.ok) {
      checks.push({ check: 'generate', ok: false, detail: { index: i, scale, ...r.error } })
      return done('generate', { generate: r.error, input: text.slice(0, 2000) })
    }
  }
  checks.push({ check: 'generate', ok: true, detail: { count: generateCount } })

  for (let i = 0; i < parsed.length; i++) {
    const want = expectedLines(ir, parsed[i])
    if (want == null) continue
    const got = outputLineCount(examples[i].output)
    if (got !== want) {
      checks.push({ check: 'outputLines', ok: false, detail: { example: i, expected: want, actual: got } })
      return done('outputLines', { example: i, expectedLines: want, actualLines: got })
    }
  }
  checks.push({ check: 'outputLines', ok: true, detail: null })
  return done(null)
}

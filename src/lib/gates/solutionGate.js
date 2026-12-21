// 게이트 B: 풀이와 완전탐색 코드의 구문, 계측 가능 형식, 예제 대조, 스트레스 비교,
// 최대 입력 실행, 결정성, 정수 범위 조건을 검사한다.
// run(lang, { code, stdin, timeoutMs, seed }) 는 sandbox 실행 함수다(host.js 의 createSandboxRunner).

import { parse } from 'acorn'
import { generate, fitsScale, STRESS_LADDER, IrError } from '../irGen.js'
import { DEFAULT_LIMITS, constraintSource, runConstraintInputs } from './formatGate.js'

// 입력 조건 검사가 있을 때 만들 무작위 후보 수와, 대조를 하려면 통과해야 하는 최소 수
export const CONSTRAINT_CANDIDATES = 300
export const CONSTRAINT_MIN_PASSED = 30

export const EXAMPLE_TIMEOUT_MS = 2000
export const STRESS_TIMEOUT_MS = 1000
export const MAX_RUN_CAP_MS = 20000
const TWO_53 = 2n ** 53n
const CLIP = 2000

const clip = (s) => (s == null ? s : String(s).slice(0, CLIP))

// 완전탐색 시간 초과 뒤 2차 대조의 크기 구간. 0 은 개수 변수를 하한 근처(SCALE_FLOOR)까지 줄인다
const SMALL_LADDER = [0, STRESS_LADDER[0], STRESS_LADDER[1]]
const GEN_TRIES = 8

// 범위 충돌(예: 정점 1개에 간선 하한 1)로 생성이 실패하면 시드를 바꿔 다시 만든다
function genRetry(ir, seed, scale, opts) {
  let last
  for (let t = 0; t < GEN_TRIES; t++) {
    try {
      return generate(ir, t ? `${seed}:t${t}` : seed, scale, opts)
    } catch (e) {
      if (!(e instanceof IrError)) throw e
      last = e
    }
  }
  throw last
}

// ---------- 구문과 계측 가능 형식 ----------

// allowReturn: 최상위 return 허용. 풀이는 계측기(tracer/insert.js)와 같은 규칙으로 읽어야 해서 허용하지 않는다.
export function parseJs(code, allowReturn = false) {
  return parse(String(code), {
    ecmaVersion: 'latest',
    sourceType: 'script',
    locations: true,
    allowReturnOutsideFunction: allowReturn,
    allowHashBang: true,
  })
}

export function checkSyntax(code, allowReturn = false) {
  try {
    parseJs(code, allowReturn)
    return null
  } catch (e) {
    return { message: e.message, line: e.loc ? e.loc.line : null, column: e.loc ? e.loc.column : null }
  }
}

function walk(node, fn, parent = null) {
  if (!node || typeof node.type !== 'string') return
  fn(node, parent)
  for (const key of Object.keys(node)) {
    if (key === 'loc') continue
    const v = node[key]
    if (Array.isArray(v)) { for (const c of v) if (c && typeof c.type === 'string') walk(c, fn, node) }
    else if (v && typeof v.type === 'string') walk(v, fn, node)
  }
}

const LOOPS = new Set(['ForStatement', 'ForInStatement', 'ForOfStatement', 'WhileStatement', 'DoWhileStatement'])

// 한 줄에 문장 하나, if와 반복문 본문은 중괄호 블록, getter, setter, Proxy 없음.
// 결과: 위반 배열 [{ rule, line, message }]
export function checkInstrumentable(code) {
  const ast = parseJs(code)
  const out = []
  const startLines = new Map()
  const noteBody = (list) => {
    for (const st of list) {
      const l = st.loc.start.line
      if (startLines.has(l)) out.push({ rule: 'one-statement-per-line', line: l, message: 'more than one statement starts on this line' })
      else startLines.set(l, st)
    }
  }
  walk(ast, (n) => {
    if (n.type === 'Program' || n.type === 'BlockStatement' || n.type === 'StaticBlock') noteBody(n.body)
    else if (n.type === 'SwitchCase') noteBody(n.consequent)
    if (n.type === 'IfStatement') {
      if (n.consequent.type !== 'BlockStatement') out.push({ rule: 'block-body', line: n.loc.start.line, message: 'if body must be a { } block' })
      if (n.alternate && n.alternate.type !== 'BlockStatement' && n.alternate.type !== 'IfStatement') out.push({ rule: 'block-body', line: n.alternate.loc.start.line, message: 'else body must be a { } block' })
    }
    if (LOOPS.has(n.type) && n.body.type !== 'BlockStatement') out.push({ rule: 'block-body', line: n.loc.start.line, message: 'loop body must be a { } block' })
    if ((n.type === 'Property' || n.type === 'MethodDefinition') && (n.kind === 'get' || n.kind === 'set')) out.push({ rule: 'accessor', line: n.loc.start.line, message: `${n.kind}ter definition is not allowed` })
    if (n.type === 'Identifier' && n.name === 'Proxy') out.push({ rule: 'proxy', line: n.loc.start.line, message: 'Proxy is not allowed' })
    if (n.type === 'MemberExpression' && !n.computed && n.property.type === 'Identifier' && /^__(define|lookup)(Getter|Setter)__$/.test(n.property.name)) out.push({ rule: 'accessor', line: n.loc.start.line, message: `${n.property.name} is not allowed` })
    if (n.type === 'CallExpression' && n.callee.type === 'MemberExpression' && !n.callee.computed && /^define(Property|Properties)$/.test(n.callee.property.name || '')) {
      let hasAccessor = false
      walk(n, (m) => { if (m.type === 'Property' && !m.computed && m.key && (m.key.name === 'get' || m.key.name === 'set' || m.key.value === 'get' || m.key.value === 'set')) hasAccessor = true })
      if (hasAccessor) out.push({ rule: 'accessor', line: n.loc.start.line, message: 'defineProperty with get or set is not allowed' })
    }
  })
  return out
}

// ---------- 출력 비교 ----------

function normLines(s) {
  return String(s == null ? '' : s).replace(/\r\n?/g, '\n').split('\n').map((l) => l.replace(/[ \t]+$/, '')).join('\n').replace(/\n+$/, '')
}
const tokens = (s) => String(s == null ? '' : s).split(/\s+/).filter(Boolean)

// judge.type 이 exact, token, float 일 때 expected 와 actual 이 같은지. special 은 checker 로 따로 본다.
export function compareOutput(judge, expected, actual) {
  const type = (judge && judge.type) || 'exact'
  if (type === 'exact') return normLines(expected) === normLines(actual)
  const a = tokens(expected), b = tokens(actual)
  if (a.length !== b.length) return false
  if (type === 'float') {
    const abs = judge.floatAbs || 0, rel = judge.floatRel || 0
    for (let i = 0; i < a.length; i++) {
      if (a[i] === b[i]) continue
      const x = Number(a[i]), y = Number(b[i])
      if (!Number.isFinite(x) || !Number.isFinite(y)) return false
      if (Math.abs(y - x) > Math.max(abs, rel * Math.abs(x))) return false
    }
    return true
  }
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

// special 판정용 래퍼. checker 함수(또는 module.exports)를 sandbox 안에서 부르고 결과를 JSON 한 줄로 낸다.
export function checkerProgram(checkerSrc, input, output) {
  return `${checkerSrc}\n;(function () {\n` +
    `var f = typeof checker === 'function' ? checker : (module.exports && typeof module.exports.checker === 'function' ? module.exports.checker : module.exports);\n` +
    `var r = f(${JSON.stringify(String(input))}, ${JSON.stringify(String(output))});\n` +
    `console.log(JSON.stringify(r == null ? null : { ok: !!r.ok, score: r.score == null ? null : r.score }));\n})();\n`
}

async function runChecker(run, checkerSrc, input, output) {
  const res = await run('js', { code: checkerProgram(checkerSrc, input, output), stdin: '', timeoutMs: EXAMPLE_TIMEOUT_MS })
  if (res.status !== 'ok') return { ok: false, score: null, error: res.status }
  try {
    const r = JSON.parse(res.stdout.trim().split('\n').pop())
    return r && typeof r === 'object' ? r : { ok: false, score: null, error: 'checker returned nothing' }
  } catch {
    return { ok: false, score: null, error: 'checker output is not JSON' }
  }
}

// 기준 출력(reference)과 대상 출력(actual)이 판정 유형대로 같은지. special 은 checker 의 ok 와 score 를 본다.
export async function judgeOutputs({ ir, run, checker, input, reference, actual }) {
  if (ir.judge && ir.judge.type === 'special') {
    if (!checker) return { ok: false, why: 'special judge without checker' }
    const got = await runChecker(run, checker, input, actual)
    if (!got.ok) return { ok: false, why: got.error || 'checker rejected output' }
    if (reference == null) return { ok: true }
    const ref = await runChecker(run, checker, input, reference)
    if (ref.score != null && got.score !== ref.score) return { ok: false, why: `score ${got.score} differs from ${ref.score}` }
    return { ok: true }
  }
  return compareOutput(ir.judge, reference, actual) ? { ok: true } : { ok: false, why: 'output differs' }
}

// ---------- 정수 범위 조건 ----------

function toBig(x) {
  if (typeof x === 'number') return Number.isFinite(x) ? BigInt(Math.trunc(Math.abs(x))) : null
  const s = String(x == null ? '' : x).trim()
  if (/^[+-]?\d+$/.test(s)) return BigInt(s.replace(/^[+-]/, ''))
  if (/^[+-]?\d+(\.\d+)?e[+-]?\d+$/i.test(s)) return BigInt(Math.trunc(Math.abs(Number(s))))
  return null
}

// output.maxAbs 가 unknown 이거나 2^53 이상, 정수 변수 최댓값의 제곱이 2^53 이상, usesBigInt 이면 게이트 D 필수.
export function needsGateD(ir, usesBigInt) {
  if (usesBigInt) return true
  const maxAbs = ir.output ? toBig(ir.output.maxAbs) : null
  if (maxAbs == null || maxAbs >= TWO_53) return true
  let top = 0n
  for (const v of ir.vars || []) {
    if (v.type !== 'int') continue
    for (const b of [v.min, v.max]) {
      const x = toBig(b)
      if (x != null && x > top) top = x
    }
  }
  return top * top >= TWO_53
}

// ---------- 게이트 B ----------

export function splitCount(total, parts) {
  const base = Math.floor(total / parts)
  return Array.from({ length: parts }, (_, i) => base + (i < total % parts ? 1 : 0))
}

export function maxRunTimeout(ir) {
  return Math.min(MAX_RUN_CAP_MS, Math.max(1, (ir.limits && ir.limits.timeMs) || DEFAULT_LIMITS.timeMs) * 10)
}

// 결과: { ok, failed, who, checks, warnings, requiresGateD, examplesOnly, stressBlocked, stats, counterexample }
// who: 실패의 원인 쪽. solution | brute | generator | either | null
// stressBlocked: 반례 없이 무작위 대조를 하지 못한 원인 쪽. generator | brute | null. 값이 있으면 예제만 대조한 통과(examplesOnly)다
// maxInput 이 false 면 최대 입력 실행을 하지 않는다(작은 입력에서만 도는 시각화용 풀이)
export async function runSolutionGate({
  ir, solution, brute, examples, run,
  seed = 'gateB', stressCount = 200, minExecuted = Math.min(50, stressCount), mismatchCap = 5,
  maxInput = true,
  onProgress = () => {},
}) {
  const checks = []
  const warnings = []
  const stats = { examples: 0, bruteExamples: 0, stressExecuted: 0, stressSkippedRungs: [], maxRuns: 0 }
  const requiresGateD = needsGateD(ir, !!(solution && solution.usesBigInt))
  const unmodeled = Array.isArray(ir.unmodeledConstraints) && ir.unmodeledConstraints.length > 0
  // 식으로 못 적은 조건이 있으면 check 를 통과한 무작위 입력만 쓰고, check 가 없거나 통과분이 적으면 예제만 대조한다
  const checkSrc = unmodeled ? constraintSource(ir) : null
  let examplesOnly = unmodeled && !checkSrc
  const checker = brute && brute.checker ? brute.checker : null
  let counterexample = null
  let who = null
  let stressBlocked = null
  const result = (failed) => ({ ok: !failed, failed: failed || null, who: failed ? who : null, checks, warnings, requiresGateD, examplesOnly, stressBlocked, stats, counterexample })
  const fail = (check, detail, by = 'solution') => { who = by; checks.push({ check, ok: false, detail }); return result(check) }
  const pass = (check, detail = null) => checks.push({ check, ok: true, detail })
  // 반례 없이 무작위 대조를 하지 못한 경우(by: generator 는 입력 생성 실패, brute 는 완전탐색 시간 초과로 대조 수 부족).
  // 예제를 하나라도 통과했으면 stress 를 통과하지 못한 검사로 남기고 예제만 대조한 결과로 이어 간다(null 반환). 아니면 실패 결과
  const blockStress = (by, detail) => {
    if (!stats.examples) return fail('stress', detail, by)
    checks.push({ check: 'stress', ok: false, detail })
    stressBlocked = by
    examplesOnly = true
    warnings.push({ kind: by === 'generator' ? 'generator-failed' : 'brute-too-slow' })
    return null
  }

  // 구문
  const synErr = { solution: checkSyntax(solution.code), brute: brute ? checkSyntax(brute.code, true) : null, checker: checker ? checkSyntax(checker, true) : null }
  if (synErr.solution || synErr.brute || synErr.checker) return fail('syntax', synErr, synErr.solution ? 'solution' : 'brute')
  pass('syntax')

  // 계측 가능 형식
  const shapeErr = checkInstrumentable(solution.code)
  if (shapeErr.length) return fail('instrumentable', shapeErr)
  pass('instrumentable')

  // 예제 대조
  const ladderTop = STRESS_LADDER[STRESS_LADDER.length - 1]
  let firstOut = null
  for (let i = 0; i < examples.length; i++) {
    const ex = examples[i]
    onProgress({ phase: 'examples', done: i, total: examples.length })
    const r = await run('js', { code: solution.code, stdin: ex.input, timeoutMs: EXAMPLE_TIMEOUT_MS, seed })
    if (r.status !== 'ok') {
      counterexample = { input: clip(ex.input), expected: clip(ex.output), actual: clip(r.stdout), status: r.status, error: r.error, example: i }
      return fail('examples', { example: i, who: 'solution', status: r.status, error: r.error })
    }
    if (i === 0) firstOut = r.stdout
    const j = await judgeOutputs({ ir, run, checker, input: ex.input, reference: ex.output, actual: r.stdout })
    if (!j.ok) {
      counterexample = { input: clip(ex.input), expected: clip(ex.output), actual: clip(r.stdout), status: 'wrong', example: i }
      return fail('examples', { example: i, who: 'solution', why: j.why })
    }
    stats.examples++
    if (brute && fitsScale(ir, ex.input, ladderTop)) {
      const b = await run('js', { code: brute.code, stdin: ex.input, timeoutMs: EXAMPLE_TIMEOUT_MS, seed })
      const bj = b.status === 'ok' ? await judgeOutputs({ ir, run, checker, input: ex.input, reference: ex.output, actual: b.stdout }) : { ok: false, why: b.status }
      if (!bj.ok) {
        // 예제 정답과 다른 쪽은 완전탐색이다. 풀이 수정으로 보내지 않게 검사 이름을 따로 둔다.
        counterexample = { input: clip(ex.input), expected: clip(ex.output), brute: clip(b.stdout), solution: clip(r.stdout), who: 'brute', status: b.status === 'ok' ? 'wrong' : b.status, example: i }
        return fail('bruteExamples', { example: i, status: b.status, why: bj.why }, 'brute')
      }
      stats.bruteExamples++
    }
  }
  pass('examples', { solution: stats.examples, brute: stats.bruteExamples })
  if (examples.length === 1) warnings.push({ kind: 'single-example' })

  // 입력 조건 검사로 무작위 후보를 거른다. 반환 pool[rung] 은 그 크기 구간에서 통과한 입력
  const buildPool = async (tag, values, ladder) => {
    const per = splitCount(CONSTRAINT_CANDIDATES, ladder.length)
    const cands = []
    for (let rung = 0; rung < ladder.length; rung++) {
      for (let k = 0; k < per[rung]; k++) cands.push({ rung, input: genRetry(ir, `${seed}:${tag}${rung}:${k}`, ladder[rung], { values }) })
    }
    onProgress({ phase: 'constraint', done: 0, total: cands.length })
    const r = await runConstraintInputs(run, checkSrc, cands.map((c) => c.input))
    const passed = r.ok ? cands.filter((_, i) => r.results[i]) : []
    return { generated: cands.length, passed: passed.length, error: r.ok ? null : r.error, pool: ladder.map((_, rung) => passed.filter((c) => c.rung === rung).map((c) => c.input)) }
  }
  let pool = null
  // pool 을 대조할 때의 크기 구간. 구간마다 stressCount 를 나눈 몫까지만 대조한다
  let poolLadder = STRESS_LADDER
  // 조건을 통과한 후보가 기준보다 적을 때 남은 입력. 기준에는 못 미쳐도 버리지 않고 풀이와 완전탐색을 대조한다
  let fewInputs = []
  if (checkSrc && brute) {
    let built = null
    try { built = await buildPool('c', 'full', STRESS_LADDER) } catch (e) {
      const blocked = blockStress('generator', { message: e instanceof IrError ? e.message : String(e && e.message) })
      if (blocked) return blocked
    }
    if (built) {
      stats.constraint = { generated: built.generated, passed: built.passed, error: built.error }
      if (built.passed < CONSTRAINT_MIN_PASSED) {
        // 큰 입력일수록 조건(정렬, 서로 다른 값, 구간 순서 등)을 우연히 만족하기 어렵다. 개수와 값 범위를 줄인 후보로 한 번 더 거른다
        // 검사 프로그램 자체의 오류(구문 오류, check 없음, 결과 모양 틀림)는 입력을 줄여도 같으므로 다시 거르지 않는다.
        // 시간 초과와 출력 상한은 입력 크기에 달려 있어 작은 후보로는 끝날 수 있다
        const fixedError = built.error && (built.error.status === 'error' || built.error.status === 'bad-output')
        let small = null
        if (!fixedError) {
          try { small = await buildPool('x', 'scaled', SMALL_LADDER) } catch { small = null }
        }
        if (small) stats.constraint.small = { generated: small.generated, passed: small.passed, error: small.error }
        // 합친 입력은 한 구간으로 대조하고, 완전탐색이 시간 초과면 그 구간의 나머지를 건너뛴다. 짧은 입력부터 대조해 큰 입력의 시간 초과가 작은 입력의 대조를 막지 않게 한다
        const merged = [...new Set([...built.pool.flat(), ...(small ? small.pool.flat() : [])])].sort((a, b) => a.length - b.length)
        if (merged.length >= CONSTRAINT_MIN_PASSED) {
          // 합쳐서 기준을 넘으면 그 입력으로 보통의 대조를 한다. 구간을 하나로 두어 stressCount 전체를 그 입력에 쓴다
          // (구간 셋으로 나누면 stressCount 50 일 때 17건만 대조해 기준 30 에 못 미친다)
          poolLadder = [STRESS_LADDER[0]]
          pool = [merged]
          stats.constraint.pooled = merged.length
        } else {
          examplesOnly = true
          fewInputs = merged
          warnings.push({ kind: 'constraint-check-few', generated: built.generated + (small ? small.generated : 0), passed: merged.length })
        }
      } else {
        pool = built.pool
      }
    }
  }

  const mismatches = []
  // 한 번의 대조 패스. inputs 가 있으면 그 입력(구간별)을, 없으면 ladder 의 크기로 만든 입력을 쓴다.
  // 입력 생성이 실패하면 거기서 멈추고 그 내용({ rung, message })을, 끝까지 돌면 null 을 돌려준다
  const stressPass = async (tag, values, ladder, inputs) => {
    const quota = splitCount(stressCount, ladder.length)
    for (let rung = 0; rung < ladder.length && mismatches.length < mismatchCap; rung++) {
      const scale = ladder[rung]
      const count = inputs ? Math.min(inputs[rung].length, quota[rung]) : quota[rung]
      for (let k = 0; k < count && mismatches.length < mismatchCap; k++) {
        onProgress({ phase: 'stress', done: stats.stressExecuted, total: stressCount })
        let input
        if (inputs) input = inputs[rung][k]
        else {
          try { input = genRetry(ir, `${seed}:${tag}${rung}:${k}`, scale, { values }) } catch (e) {
            return { rung, message: e instanceof IrError ? e.message : String(e && e.message) }
          }
        }
        // 완전탐색과 풀이를 서로 다른 sandbox(lane)에서 동시에 돌린다. 완전탐색이 시간 초과나 출력 상한이면 풀이 결과는 쓰지 않는다
        const [b, s] = await Promise.all([
          run('js', { code: brute.code, stdin: input, timeoutMs: STRESS_TIMEOUT_MS, seed }),
          run('js', { code: solution.code, stdin: input, timeoutMs: STRESS_TIMEOUT_MS, seed, lane: 1 }),
        ])
        if (b.status === 'timeout') { stats.stressSkippedRungs.push({ rung, scale, at: k, values }); break }
        // 기대 출력이 sandbox 출력 상한을 넘는 입력은 대조할 수 없으므로 빼고 수만 센다
        if (b.status === 'output-limit') { stats.stressOutputLimited = (stats.stressOutputLimited || 0) + 1; continue }
        stats.stressExecuted++
        if (values === 'scaled') stats.stressScaledValues = (stats.stressScaledValues || 0) + 1
        if (b.status !== 'ok') { mismatches.push({ input, who: 'brute', status: b.status, error: b.error, brute: b.stdout, solution: s.stdout }); continue }
        if (s.status !== 'ok') { mismatches.push({ input, who: 'solution', status: s.status, error: s.error, brute: b.stdout, solution: s.stdout }); continue }
        const j = await judgeOutputs({ ir, run, checker, input, reference: b.stdout, actual: s.stdout })
        if (!j.ok) mismatches.push({ input, who: 'either', why: j.why, brute: b.stdout, solution: s.stdout })
      }
    }
    return null
  }
  // 반례가 나왔을 때의 실패 결과. 가장 짧은 입력을 반례로 고른다
  const failStress = () => {
    const m = mismatches.reduce((a, b) => (b.input.length < a.input.length ? b : a))
    counterexample = { input: clip(m.input), brute: clip(m.brute), solution: clip(m.solution), who: m.who, status: m.status || 'wrong' }
    return fail('stress', { mismatches: mismatches.length, executed: stats.stressExecuted }, m.who)
  }

  if (examplesOnly) {
    // 조건을 통과한 후보가 기준보다 적어도 있는 만큼은 대조한다. 불일치가 나오면 보통의 대조와 같이 실패로 돌려준다.
    // 불일치가 없으면 대조 수가 기준에 못 미치므로 예제만 대조한 결과로 남는다(stats.stressExecuted 에 대조한 수가 남는다)
    if (fewInputs.length && brute && !stressBlocked) {
      await stressPass('f', 'full', [STRESS_LADDER[0]], [fewInputs])
      if (stats.stressSkippedRungs.length) warnings.push({ kind: 'stress-rung-skipped', rungs: stats.stressSkippedRungs })
      if (mismatches.length) {
        // 실패 결과는 예제만 대조한 통과가 아니다(보통의 대조 실패와 같은 값)
        examplesOnly = false
        return failStress()
      }
    }
    // 무작위 입력을 하나라도 대조했으면 "만들 수 없어 예제로만 확인" 경고는 내지 않는다(constraint-check-few 가 사유를 적는다)
    if (!stressBlocked && !stats.stressExecuted) warnings.push({ kind: 'examples-only', constraints: ir.unmodeledConstraints })
  } else {
    // 스트레스 비교
    if (brute) {
      // 거른 입력으로 대조할 때는 통과분 수가 기준이다(30 이상이면 대조한다)
      const required = pool ? Math.min(minExecuted, CONSTRAINT_MIN_PASSED) : minExecuted
      let genFail = await stressPass('s', 'full', pool ? poolLadder : STRESS_LADDER, pool)
      // 완전탐색이 시간 초과로 멈춰 대조 수가 모자라면, 개수와 값 범위를 모두 줄인 입력으로 한 번 더 대조한다
      if (!genFail && !mismatches.length && stats.stressExecuted < required && stats.stressSkippedRungs.length) {
        let inputs = null
        if (pool) {
          try { inputs = (await buildPool('w', 'scaled', SMALL_LADDER)).pool } catch { inputs = SMALL_LADDER.map(() => []) }
        }
        genFail = await stressPass('v', 'scaled', SMALL_LADDER, inputs)
      }
      if (stats.stressSkippedRungs.length) warnings.push({ kind: 'stress-rung-skipped', rungs: stats.stressSkippedRungs })
      if (mismatches.length) return failStress()
      // 반례가 없는데 대조를 끝내지 못했으면 예제만 대조한 결과로 바꾼다
      let blocked = null
      if (genFail) blocked = blockStress('generator', genFail)
      else if (stats.stressExecuted < required) blocked = blockStress('brute', { reason: 'too-few-executed', executed: stats.stressExecuted, required })
      else pass('stress', { executed: stats.stressExecuted })
      if (blocked) return blocked
    }

    // 최대 입력 실행. 무작위 대조를 하지 못해 예제만 대조한 결과가 되었으면 하지 않는다
    const limit = maxRunTimeout(ir)
    const budget = (ir.limits && ir.limits.timeMs) || DEFAULT_LIMITS.timeMs
    const runMax = maxInput && !stressBlocked
    for (const shape of runMax ? ['random', 'sorted', 'same'] : []) {
      onProgress({ phase: 'max', shape })
      let input
      try { input = generate(ir, `${seed}:max:${shape}`, 1, { shape, counts: 'max' }) } catch (e) {
        warnings.push({ kind: 'max-input-not-generated', shape, message: e instanceof IrError ? `${e.code}: ${e.message}` : String(e && e.message) })
        continue
      }
      // 입력 조건 검사가 있으면 통과한 최대 입력만 실행한다
      if (checkSrc) {
        const c = await runConstraintInputs(run, checkSrc, [input], limit)
        if (!c.ok || !c.results[0]) {
          warnings.push({ kind: 'max-input-filtered', shape })
          continue
        }
      }
      const r = await run('js', { code: solution.code, stdin: input, timeoutMs: limit, seed })
      stats.maxRuns++
      if (r.status === 'recursion') {
        counterexample = { input: clip(input), status: 'recursion', shape }
        return fail('maxInput', { shape, status: 'recursion', error: r.error })
      }
      // 출력 자체가 sandbox 상한보다 큰 문제는 최대 입력에서 시간을 확인할 수 없다
      if (r.status === 'output-limit') {
        warnings.push({ kind: 'max-output-limit', shape })
        continue
      }
      if (r.status !== 'ok') {
        counterexample = { input: clip(input), status: r.status, shape, error: r.error }
        return fail('maxInput', { shape, status: r.status, timeMs: r.timeMs, limitMs: limit })
      }
      if (r.timeMs > budget) warnings.push({ kind: 'slow', shape, timeMs: Math.round(r.timeMs), budgetMs: budget })
    }
    if (runMax) pass('maxInput', { runs: stats.maxRuns, limitMs: limit })
  }

  // 결정성
  if (examples.length) {
    const again = await run('js', { code: solution.code, stdin: examples[0].input, timeoutMs: EXAMPLE_TIMEOUT_MS, seed })
    if (again.status !== 'ok' || again.stdout !== firstOut) return fail('determinism', { example: 0 })
    pass('determinism')
  }

  checks.push({ check: 'integerRange', ok: true, detail: { requiresGateD } })
  return result(null)
}

// 틀린 변형의 반례 찾기. 정답 풀이(code)와 모델이 쓴 변형(variant)을 같은 입력으로 sandbox 에서 실행해
// 출력이 다른 가장 작은 입력을 찾는다. 결과는 부가 화면에만 쓰고 등급과 게이트 판정에는 쓰지 않는다.
// run(lang, { code, stdin, timeoutMs, seed }) 는 sandbox 실행 함수다(host.js 의 createSandboxRunner).

import { generate, IrError } from '../irGen.js'
import { checkSyntax, judgeOutputs, splitCount, EXAMPLE_TIMEOUT_MS, STRESS_TIMEOUT_MS } from './solutionGate.js'

// 예제와 생성 입력을 합친 최대 입력 수
export const MISTAKE_MAX_INPUTS = 200
// 생성 입력의 크기 단계. 앞쪽일수록 작다. values 가 scaled 면 정수 값 변수의 범위도 같은 비율로 줄인다
export const MISTAKE_RUNGS = [
  { scale: 0, values: 'scaled' },
  { scale: 0, values: 'full' },
  { scale: 0.0002, values: 'scaled' },
  { scale: 0.0002, values: 'full' },
  { scale: 0.001, values: 'full' },
  { scale: 0.005, values: 'full' },
]
// 변형이 이렇게 끝나면 반례로 본다. crashed, unavailable 은 실행 환경 문제라 보지 않는다
const WRONG_STATUS = new Set(['error', 'timeout', 'recursion', 'output-limit'])
const CLIP = 2000
const clip = (s) => (s == null ? s : String(s).slice(0, CLIP))
const sizeOf = (s) => new TextEncoder().encode(String(s)).length

/*
 * 검사할 입력 목록: 예제와 irGen 입력을 바이트 수가 작은 순서로(같으면 예제 먼저, 그다음 만든 순서).
 * 같은 입력은 한 번만 넣는다. IR 이 없거나 모델링하지 못한 조건이 있으면 예제만 쓴다.
 * 반환: [{ input, source: 'example' | 'random', tag, bytes }]
 */
export function mistakeInputs(ir, examples, seed, limit = MISTAKE_MAX_INPUTS) {
  const out = []
  const seen = new Set()
  const add = (input, source, tag) => {
    const s = String(input)
    if (seen.has(s) || out.length >= limit) return
    seen.add(s)
    out.push({ input: s, source, tag, bytes: sizeOf(s) })
  }
  ;(examples || []).forEach((ex, i) => add(ex.input, 'example', i))
  const modeled = ir && !(Array.isArray(ir.unmodeledConstraints) && ir.unmodeledConstraints.length)
  if (modeled) {
    const per = splitCount(Math.max(0, limit - out.length), MISTAKE_RUNGS.length)
    MISTAKE_RUNGS.forEach((rung, r) => {
      for (let k = 0; k < per[r]; k++) {
        try {
          add(generate(ir, `${seed}:m${r}:${k}`, rung.scale, { values: rung.values }), 'random', `${r}:${k}`)
        } catch (e) {
          if (!(e instanceof IrError)) throw e
        }
      }
    })
  }
  const order = out.map((c, i) => ({ c, i }))
  order.sort((a, b) => a.c.bytes - b.c.bytes || (a.c.source === b.c.source ? 0 : a.c.source === 'example' ? -1 : 1) || a.i - b.i)
  return order.map((x) => x.c)
}

/*
 * 두 코드의 줄 단위 차이(최장 공통 부분열). 반환: [{ kind: 'same' | 'del' | 'add', text, a, b }]
 * a 는 code 의 줄 번호, b 는 variant 의 줄 번호(1부터, 없는 쪽은 null). 표가 너무 크면 같은 위치끼리 비교한다.
 */
export function lineDiff(code, variant) {
  const A = String(code == null ? '' : code).replace(/\r\n?/g, '\n').split('\n')
  const B = String(variant == null ? '' : variant).replace(/\r\n?/g, '\n').split('\n')
  const n = A.length
  const m = B.length
  const ops = []
  if (n * m > 4000000) {
    for (let i = 0; i < Math.max(n, m); i++) {
      if (i < n && i < m && A[i] === B[i]) ops.push({ kind: 'same', text: A[i], a: i + 1, b: i + 1 })
      else {
        if (i < n) ops.push({ kind: 'del', text: A[i], a: i + 1, b: null })
        if (i < m) ops.push({ kind: 'add', text: B[i], a: null, b: i + 1 })
      }
    }
    return ops
  }
  // L[i][j]: A[i..], B[j..] 의 최장 공통 부분열 길이
  const L = Array.from({ length: n + 1 }, () => new Int32Array(m + 1))
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1])
  }
  let i = 0
  let j = 0
  while (i < n || j < m) {
    if (i < n && j < m && A[i] === B[j]) { ops.push({ kind: 'same', text: A[i], a: i + 1, b: j + 1 }); i++; j++ }
    else if (i < n && (j >= m || L[i + 1][j] >= L[i][j + 1])) { ops.push({ kind: 'del', text: A[i], a: i + 1, b: null }); i++ }
    else { ops.push({ kind: 'add', text: B[j], a: null, b: j + 1 }); j++ }
  }
  return ops
}

/*
 * 변형의 반례를 찾는다. checker 는 special 판정 문제의 checker 원문(없으면 null).
 * 반환: 찾으면 { ok: true, counterexample: { input, expected, actual, status, why, source, tag, bytes }, tried, diff }
 *       못 찾으면 { ok: false, reason, tried, diff, detail }
 *       reason: SYNTAX(변형 구문 오류), SPECIAL_JUDGE(special 판정인데 checker 없음), RUNTIME(실행 환경 없음), NO_COUNTEREXAMPLE
 */
export async function runMistakeGate({ code, variant, ir, examples, run, seed = 'mistake', checker = null, limit = MISTAKE_MAX_INPUTS, onProgress = () => {} }) {
  const diff = lineDiff(code, variant)
  let tried = 0
  const fail = (reason, detail = null) => ({ ok: false, reason, tried, diff, detail })
  const syn = checkSyntax(variant)
  if (syn) return fail('SYNTAX', syn)
  if (!diff.some((d) => d.kind !== 'same')) return fail('NO_COUNTEREXAMPLE')
  if (ir && ir.judge && ir.judge.type === 'special' && !checker) return fail('SPECIAL_JUDGE')

  const inputs = mistakeInputs(ir, examples, seed, limit)
  for (let k = 0; k < inputs.length; k++) {
    const c = inputs[k]
    onProgress({ done: k, total: inputs.length })
    const timeoutMs = c.source === 'example' ? EXAMPLE_TIMEOUT_MS : STRESS_TIMEOUT_MS
    const ref = await run('js', { code, stdin: c.input, timeoutMs, seed })
    if (ref.status === 'unavailable') return fail('RUNTIME', { error: ref.error })
    if (ref.status !== 'ok') continue
    const got = await run('js', { code: variant, stdin: c.input, timeoutMs, seed })
    if (got.status === 'unavailable') return fail('RUNTIME', { error: got.error })
    tried++
    let why = null
    if (got.status !== 'ok') {
      if (!WRONG_STATUS.has(got.status)) continue
      why = got.status
    } else {
      const j = await judgeOutputs({ ir: ir || {}, run, checker, input: c.input, reference: ref.stdout, actual: got.stdout })
      if (j.ok) continue
      why = j.why || 'output differs'
    }
    return {
      ok: true,
      counterexample: { input: clip(c.input), expected: clip(ref.stdout), actual: clip(got.stdout), status: got.status, why, source: c.source, tag: c.tag, bytes: c.bytes },
      tried,
      diff,
    }
  }
  return fail('NO_COUNTEREXAMPLE')
}

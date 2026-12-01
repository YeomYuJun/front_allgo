// 게이트 D: Python 번역본과 JavaScript 풀이의 출력을 예제, 스트레스 입력, 최대 입력 3종에서 대조한다.
// run(lang, { code, stdin, timeoutMs, seed }) 는 sandbox 실행 함수다(host.js 의 createSandboxRunner).

import { generate, STRESS_LADDER, IrError } from '../irGen.js'
import { judgeOutputs, maxRunTimeout, splitCount, EXAMPLE_TIMEOUT_MS, STRESS_TIMEOUT_MS } from './solutionGate.js'

const CLIP = 2000
const clip = (s) => (s == null ? s : String(s).slice(0, CLIP))

// 결과: { ok, failed, checks, warnings, counts: { examples, stress, max }, mismatch, suspectIntegerRange }
// suspectIntegerRange: 최대 입력에서만 어긋났고 정수 범위 조건으로 불린 경우(번역 오류와 풀이의 정수 오류를 가릴 수 없다).
export async function runTranslationGate({
  ir, jsCode, pyCode, examples, run, checker = null,
  seed = 'gateD', stressCount = 50, requiredByIntegerRange = false,
  onProgress = () => {},
}) {
  const checks = []
  const warnings = []
  const counts = { examples: 0, stress: 0, max: 0 }
  let mismatch = null
  const result = (failed) => ({
    ok: !failed, failed: failed || null, checks, warnings, counts, mismatch,
    suspectIntegerRange: !!(mismatch && mismatch.stage === 'max' && requiredByIntegerRange),
  })

  const cases = []
  examples.forEach((ex, i) => cases.push({ stage: 'examples', input: ex.input, timeoutMs: EXAMPLE_TIMEOUT_MS, tag: i }))
  if (!(Array.isArray(ir.unmodeledConstraints) && ir.unmodeledConstraints.length)) {
    const per = splitCount(stressCount, STRESS_LADDER.length)
    STRESS_LADDER.forEach((scale, rung) => {
      for (let k = 0; k < per[rung]; k++) cases.push({ stage: 'stress', gen: () => generate(ir, `${seed}:s${rung}:${k}`, scale), timeoutMs: STRESS_TIMEOUT_MS, tag: `${rung}:${k}` })
    })
    for (const shape of ['random', 'sorted', 'same']) {
      cases.push({ stage: 'max', gen: () => generate(ir, `${seed}:max:${shape}`, 1, { shape, counts: 'max' }), timeoutMs: maxRunTimeout(ir), tag: shape })
    }
  } else {
    warnings.push({ kind: 'examples-only', constraints: ir.unmodeledConstraints })
  }

  for (let i = 0; i < cases.length; i++) {
    const c = cases[i]
    onProgress({ phase: c.stage, done: i, total: cases.length })
    let input = c.input
    if (input == null) {
      try { input = c.gen() } catch (e) {
        warnings.push({ kind: 'input-not-generated', stage: c.stage, tag: c.tag, message: e instanceof IrError ? `${e.code}: ${e.message}` : String(e && e.message) })
        continue
      }
    }
    const js = await run('js', { code: jsCode, stdin: input, timeoutMs: c.timeoutMs, seed })
    if (js.status !== 'ok') {
      warnings.push({ kind: 'js-not-ok', stage: c.stage, tag: c.tag, status: js.status })
      continue
    }
    const py = await run('py', { code: pyCode, stdin: input, timeoutMs: c.timeoutMs, seed })
    if (py.status === 'unavailable') {
      checks.push({ check: 'runtime', ok: false, detail: { error: py.error } })
      return result('runtime')
    }
    if (py.status === 'timeout' && c.stage === 'max') {
      warnings.push({ kind: 'big-not-compared', tag: c.tag, timeMs: c.timeoutMs })
      continue
    }
    if (py.status !== 'ok') {
      mismatch = { stage: c.stage, tag: c.tag, input: clip(input), js: clip(js.stdout), py: clip(py.stdout), status: py.status, error: py.error }
      checks.push({ check: c.stage, ok: false, detail: { tag: c.tag, status: py.status } })
      return result(c.stage)
    }
    const j = await judgeOutputs({ ir, run, checker, input, reference: js.stdout, actual: py.stdout })
    if (!j.ok) {
      mismatch = { stage: c.stage, tag: c.tag, input: clip(input), js: clip(js.stdout), py: clip(py.stdout), status: 'wrong', why: j.why }
      checks.push({ check: c.stage, ok: false, detail: { tag: c.tag, why: j.why } })
      return result(c.stage)
    }
    counts[c.stage]++
  }
  checks.push({ check: 'compare', ok: true, detail: { ...counts } })
  return result(null)
}

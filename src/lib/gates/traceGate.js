// 게이트 C: 삽입 목록 검사(호출 형식, 인자 순수성, 위치), 출력 동일, 프레임 수, 기록 스키마,
// 뷰 커버리지, 뷰 일치, 결정성을 예제마다 검사한다.
// run(lang, { code, stdin, timeoutMs, seed, prelude }) 는 sandbox 실행 함수다(host.js 의 createSandboxRunner).

import schemaSrc from '../tracer/schema.js?raw'
import stateSrc from '../tracer/state.js?raw'
import runtimeSrc from '../tracer/runtime.js?raw'
import { instrument } from '../tracer/insert.js'
import { validateTrace, LIMITS } from '../tracer/schema.js'
import { EXAMPLE_TIMEOUT_MS } from './solutionGate.js'

export const TARGET_FRAMES = 1500

// ES 모듈 소스에서 import 문과 export 키워드를 지워 함수 본문 안에서 돌 수 있게 한다
export function stripModule(src) {
  return src
    .replace(/^import\s[\s\S]*?\sfrom\s+['"][^'"]+['"]\s*;?[ \t]*$/gm, '')
    .replace(/^export\s+(?=(?:async\s+)?(?:const|let|function|class)\b)/gm, '')
    .replace(/^export\s*\{[^}]*\}\s*(?:from\s+['"][^'"]+['"])?\s*;?[ \t]*$/gm, '')
}

const TRACER_BODY = [schemaSrc, stateSrc, runtimeSrc].map(stripModule).join('\n')

// sandbox prelude: Worker 안에서 __t 를 만들고, 실행 뒤 봉투를 extra 로 돌려준다
export function tracerPrelude(opts = {}) {
  return `${TRACER_BODY}\nconst __agmTracer = createTracer(${JSON.stringify(opts)});\nreturn { globals: { __t: __agmTracer.__t }, collect: () => __agmTracer.envelope() };`
}

// 삽입 위반 코드를 검사 이름으로
const INSERT_CHECK = {
  BAD_CALL: 'callForm', BAD_PLAN: 'callForm', BAD_NOTE: 'callForm',
  IMPURE_ARG: 'argPurity',
  BAD_POSITION: 'position', BAD_LINE: 'position', PARSE_ERROR: 'position',
}

function viewIdsOf(frames) {
  const ids = new Set()
  for (const f of frames) {
    const ops = f.op === 'group' ? f.args.ops : [f]
    for (const o of ops) ids.add(o.args.v)
  }
  return ids
}

function clip(s, n = 2000) { return typeof s === 'string' && s.length > n ? s.slice(0, n) : s }

/*
 * plan: 단계 3 산출물({ grade, views: [{ id, type, bind, bindScope }] ... })
 * insertions: 단계 4 산출물({ insertions, notes })
 * examples: [{ input, output }]
 * 결과: { ok, failed, checks, warnings, envelopes, code, unverifiedViews, repair }
 * repair 는 삽입 목록 수정 요청에 붙일 위반 목록이다.
 */
export async function runTraceGate({
  solutionCode, plan, insertions, examples, run,
  seed = 'gateC', maxFrames = LIMITS.maxFrames, onProgress = () => {},
}) {
  const checks = []
  const warnings = []
  const envelopes = []
  const unverified = new Set()
  let code = null
  const result = (failed, repair) => ({
    ok: !failed, failed: failed || null, checks, warnings, envelopes, code,
    unverifiedViews: [...unverified], repair: repair || null,
  })
  const fail = (check, detail) => { checks.push({ check, ok: false, detail }); return result(check, { check, detail }) }
  const pass = (check, detail = null) => checks.push({ check, ok: true, detail })

  const views = Array.isArray(plan && plan.views) ? plan.views : []
  const verify = views.filter((v) => v.bind && v.bindScope === 'top').map((v) => ({ id: v.id, bind: v.bind }))
  const ins = instrument(solutionCode, { insertions: insertions && insertions.insertions, notes: insertions && insertions.notes, verify })
  if (ins.violations.length) {
    const first = INSERT_CHECK[ins.violations[0].code] || 'position'
    for (const name of ['callForm', 'argPurity', 'position']) {
      const vs = ins.violations.filter((v) => (INSERT_CHECK[v.code] || 'position') === name)
      if (vs.length) checks.push({ check: name, ok: false, detail: vs })
      else checks.push({ check: name, ok: true, detail: null })
    }
    return result(first, { check: first, detail: ins.violations })
  }
  pass('callForm'); pass('argPurity'); pass('position')
  code = ins.code
  for (const id of ins.unbound) unverified.add(id)

  for (let i = 0; i < examples.length; i++) {
    const ex = examples[i]
    onProgress({ phase: 'trace', done: i, total: examples.length })
    const plain = await run('js', { code: solutionCode, stdin: ex.input, timeoutMs: EXAMPLE_TIMEOUT_MS, seed })
    const prelude = tracerPrelude({ maxFrames, sample: i })
    const traced = await run('js', { code, stdin: ex.input, timeoutMs: EXAMPLE_TIMEOUT_MS, seed, prelude })
    const env = traced.extra && !traced.extra.collectError ? traced.extra : null

    if (env && env.violation) {
      const v = env.violation
      const check = v.code === 'FRAME_LIMIT' || v.code === 'TRACE_TOO_LARGE' ? 'frameCount' : 'recordSchema'
      return fail(check, { example: i, violation: v })
    }
    if (traced.status !== 'ok' || plain.status !== 'ok') {
      return fail('outputSame', { example: i, status: traced.status, plainStatus: plain.status, error: traced.error, output: clip(traced.stdout), expected: clip(plain.stdout) })
    }
    if (traced.stdout !== plain.stdout) {
      return fail('outputSame', { example: i, output: clip(traced.stdout), expected: clip(plain.stdout) })
    }
    if (!env) return fail('recordSchema', { example: i, message: traced.extra && traced.extra.collectError ? traced.extra.collectError : 'no trace returned' })
    if (i === 0) pass('outputSame')

    const n = env.frames.length
    if (n < 1 || n > maxFrames) return fail('frameCount', { example: i, frames: n, max: maxFrames })
    if (n > TARGET_FRAMES) warnings.push({ kind: 'many-frames', example: i, frames: n })

    const violations = validateTrace(env)
    if (violations.length) return fail('recordSchema', { example: i, violations: violations.slice(0, 10) })

    const seen = viewIdsOf(env.frames)
    const missing = views.map((v) => v.id).filter((id) => !seen.has(id))
    if (missing.length) return fail('coverage', { example: i, missing })

    const mismatch = (env.meta.verify || []).filter((r) => !r.ok)
    if (mismatch.length) return fail('viewMatch', { example: i, mismatch })
    for (const id of env.meta.unverifiedViews || []) unverified.add(id)

    const again = await run('js', { code, stdin: ex.input, timeoutMs: EXAMPLE_TIMEOUT_MS, seed, prelude })
    if (!again.extra || JSON.stringify(again.extra.frames) !== JSON.stringify(env.frames)) {
      return fail('determinism', { example: i })
    }
    envelopes.push(env)
  }
  pass('frameCount', { frames: envelopes.map((e) => e.frames.length) })
  pass('recordSchema')
  pass('coverage')
  pass('viewMatch', { unverified: [...unverified] })
  pass('determinism')
  return result(null)
}

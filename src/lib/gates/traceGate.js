// 게이트 C: 삽입 목록 검사(호출 형식, 인자 순수성, 위치, 정적 검사), 출력 동일, 프레임 수, 기록 스키마,
// 뷰 일치, 결정성을 예제마다 검사하고 뷰 커버리지는 남은 예제 전체로 본다.
// 프레임이 없거나 규모 한도 또는 뷰 선언 크기 한도를 넘은 예제는 빼고 남은 예제로 판정한다.
// run(lang, { code, stdin, timeoutMs, seed, prelude }) 는 sandbox 실행 함수다(host.js 의 createSandboxRunner).

import schemaSrc from '@allgomath/scenekit/trace/schema.js?raw'
import stateSrc from '@allgomath/scenekit/trace/state.js?raw'
import runtimeSrc from '@allgomath/scenekit/trace/runtime.js?raw'
import observeSrc from '@allgomath/scenekit/trace/observe.js?raw'
import { instrument, observeCode } from '@allgomath/scenekit/trace/insert.js'
import { validateTrace, LIMITS, FATAL_CODES } from '@allgomath/scenekit/trace/schema.js'
import { OBSERVE_LIMITS } from '@allgomath/scenekit/trace/observe.js'
import { EXAMPLE_TIMEOUT_MS } from './solutionGate.js'
import { runReplayChecks } from './replayChecks.js'

export const TARGET_FRAMES = 1500
// 수정 요청에 붙이는 위반 수
export const REPAIR_VIOLATIONS = 20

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

// 관측 prelude: observeCode 가 붙인 __agmObserve 호출의 결과를 extra 로 돌려준다
export function observePrelude() {
  return `${stripModule(observeSrc)}\nlet __agmObs = null;\nreturn { globals: { __agmObserve: (pairs) => { __agmObs = measureVars(pairs) } }, collect: () => __agmObs };`
}

/*
 * 풀이를 예제마다 한 번 실행해 최상위 변수의 모양을 잰다(계획 요청의 preVerdict.observed).
 * 반환: [{ sample, vars }]. 끝까지 실행되지 않은 예제는 뺀다
 */
export async function observeSamples({ solutionCode, examples, run, seed = 'observe' }) {
  const code = observeCode(solutionCode, OBSERVE_LIMITS.vars, OBSERVE_LIMITS.name)
  if (!code) return []
  const out = []
  const prelude = observePrelude()
  const n = Math.min(examples.length, OBSERVE_LIMITS.samples)
  for (let i = 0; i < n; i++) {
    const r = await run('js', { code, stdin: examples[i].input, timeoutMs: EXAMPLE_TIMEOUT_MS, seed, prelude })
    const vars = r && r.status === 'ok' && r.extra && typeof r.extra === 'object' && !r.extra.collectError ? r.extra : null
    if (vars && Object.keys(vars).length) out.push({ sample: i, vars })
  }
  return out
}

// 삽입 위반 코드를 검사 이름으로. 검사 이름은 서버 signals 의 고정 목록 안에 둔다
export const INSERT_CHECK = {
  BAD_CALL: 'callForm', BAD_PLAN: 'callForm', BAD_NOTE: 'callForm',
  IMPURE_ARG: 'argPurity',
  BAD_POSITION: 'position', BAD_LINE: 'position', PARSE_ERROR: 'position', CALL_BEFORE_VIEW: 'position', UNREACHABLE: 'position',
  UNKNOWN_VIEW: 'recordSchema', UNKNOWN_TYPE: 'recordSchema', BAD_VERB: 'recordSchema', BAD_ARGS: 'recordSchema',
  BAD_SHAPE: 'recordSchema', BAD_TAG: 'recordSchema', VIEW_TYPE_MISMATCH: 'recordSchema',
  VIEW_UNUSED: 'coverage',
}
export const INSERT_CHECK_ORDER = ['callForm', 'argPurity', 'position', 'recordSchema', 'coverage']

/* 예제의 위반이 선언 크기 초과(SHAPE_TOO_LARGE)와 그 뷰를 쓰는 뒤따르는 UNKNOWN_VIEW 뿐인가 */
export function onlyShapeTooLarge(list) {
  const big = new Set(list.filter((v) => v.code === 'SHAPE_TOO_LARGE').map((v) => v.view))
  return big.size > 0 && list.every((v) => v.code === 'SHAPE_TOO_LARGE' || (v.code === 'UNKNOWN_VIEW' && big.has(v.view)))
}

function viewIdsOf(frames) {
  const ids = new Set()
  for (const f of frames) {
    const ops = f.op === 'group' ? f.args.ops : [f]
    for (const o of ops) ids.add(o.args.v)
  }
  return ids
}

/* 계획의 유형 id(문자열 2개까지). 렌더러가 유형별 배치에 쓰도록 봉투 meta.categories 에 싣는다 */
export function categoriesOf(plan) {
  const list = plan && Array.isArray(plan.categories) ? plan.categories.filter((c) => typeof c === 'string' && c.length <= 40).slice(0, 2) : []
  return list.length ? list : null
}

export function clip(s, n = 2000) { return typeof s === 'string' && s.length > n ? s.slice(0, n) : s }

/*
 * plan: 단계 3 산출물({ grade, views: [{ id, type, bind, bindScope }] ... })
 * insertions: 단계 4 산출물({ insertions, notes })
 * examples: [{ input, output }]
 * 결과: { ok, failed, checks, warnings, envelopes, code, unverifiedViews, repair, excluded }
 * envelopes 의 meta.sample 이 예제 번호다(빠진 예제가 있으면 배열 위치와 다르다).
 * repair 는 삽입 목록 수정 요청에 붙일 위반 목록이다. excluded 는 프레임이 없거나 규모 한도, 뷰 선언 크기 한도를 넘어 뺀 예제 번호다.
 * replayChecks: 켤 재생 품질 점검(replayChecks.js 의 REPLAY_CHECK_NAMES 부분 배열). 다른 검사가 모두 통과한 뒤에만 돈다.
 * 그 점검만 실패하면 결과의 soft 가 참이고 envelopes 는 채워져 있다(수정 한도를 다 쓰면 그대로 받아들일 수 있다).
 */
export async function runTraceGate({
  solutionCode, plan, insertions, examples, run,
  seed = 'gateC', maxFrames = LIMITS.maxFrames, onProgress = () => {}, replayChecks = [],
}) {
  const checks = []
  const warnings = []
  const envelopes = []
  const excluded = []
  const unverified = new Set()
  // 예제 번호별로 기록된 뷰 id(coverage 를 예제 전체로 판정할 때 쓴다)
  const seenBy = new Map()
  let code = null
  const result = (failed, repair, soft = false) => ({
    ok: !failed, failed: failed || null, checks, warnings, envelopes, code,
    unverifiedViews: [...unverified], repair: repair || null, excluded, soft,
  })
  const fail = (check, detail) => { checks.push({ check, ok: false, detail }); return result(check, { check, detail }) }
  const pass = (check, detail = null) => checks.push({ check, ok: true, detail })

  const views = Array.isArray(plan && plan.views) ? plan.views : []
  const verify = views.filter((v) => v.bind && v.bindScope === 'top').map((v) => ({ id: v.id, bind: v.bind }))
  const ins = instrument(solutionCode, {
    insertions: insertions && insertions.insertions, notes: insertions && insertions.notes, verify,
    views: views.map((v) => ({ id: v.id, type: v.type, bind: v.bind })),
  })
  if (ins.violations.length) {
    const checkOf = (v) => INSERT_CHECK[v.code] || 'position'
    for (const name of INSERT_CHECK_ORDER) {
      const vs = ins.violations.filter((v) => checkOf(v) === name)
      if (vs.length) checks.push({ check: name, ok: false, detail: vs })
      else if (name === 'callForm' || name === 'argPurity' || name === 'position') checks.push({ check: name, ok: true, detail: null })
    }
    const first = checkOf(ins.violations[0])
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

    // 규모 한도(프레임 수, 기록 크기, sync 비교량)를 넘은 예제는 재생 목록에서 빼고 다음 예제로 간다
    if (env && env.violation && FATAL_CODES.has(env.violation.code)) {
      excluded.push(i)
      warnings.push({ kind: 'frame-limit', example: i, code: env.violation.code })
      continue
    }
    // 선언 크기가 뷰 한도를 넘은 예제(입력이 큰 예제)도 같은 방식으로 뺀다
    if (env && env.violation && onlyShapeTooLarge(env.violations || [env.violation])) {
      excluded.push(i)
      warnings.push({ kind: 'frame-limit', example: i, code: 'SHAPE_TOO_LARGE' })
      continue
    }
    if (env && env.violation) {
      return fail('recordSchema', { example: i, violations: env.violations || [env.violation] })
    }
    if (traced.status !== 'ok' || plain.status !== 'ok') {
      return fail('outputSame', { example: i, status: traced.status, plainStatus: plain.status, error: traced.error, output: clip(traced.stdout), expected: clip(plain.stdout) })
    }
    if (traced.stdout !== plain.stdout) {
      return fail('outputSame', { example: i, output: clip(traced.stdout), expected: clip(plain.stdout) })
    }
    if (!env) return fail('recordSchema', { example: i, message: traced.extra && traced.extra.collectError ? traced.extra.collectError : 'no trace returned' })

    const n = env.frames.length
    // 기록할 단계가 없는 예제(경계 사례 등)도 재생 목록에서 빼고 다음 예제로 간다
    if (n < 1) {
      excluded.push(i)
      warnings.push({ kind: 'no-frames', example: i })
      continue
    }
    if (n > maxFrames) return fail('frameCount', { example: i, frames: n, max: maxFrames })
    if (n > TARGET_FRAMES) warnings.push({ kind: 'many-frames', example: i, frames: n })

    const violations = validateTrace(env)
    if (violations.length) return fail('recordSchema', { example: i, violations: violations.slice(0, REPAIR_VIOLATIONS) })

    seenBy.set(i, viewIdsOf(env.frames))

    const mismatch = (env.meta.verify || []).filter((r) => !r.ok)
    if (mismatch.length) return fail('viewMatch', { example: i, mismatch })
    for (const id of env.meta.unverifiedViews || []) unverified.add(id)

    const again = await run('js', { code, stdin: ex.input, timeoutMs: EXAMPLE_TIMEOUT_MS, seed, prelude })
    if (!again.extra || JSON.stringify(again.extra.frames) !== JSON.stringify(env.frames)) {
      return fail('determinism', { example: i })
    }
    const categories = categoriesOf(plan)
    if (categories) env.meta.categories = categories
    envelopes.push(env)
  }
  if (!envelopes.length) {
    const reasons = warnings.filter((w) => w.kind === 'frame-limit' || w.kind === 'no-frames').map((w) => ({ example: w.example, code: w.code || 'NO_FRAMES' }))
    return fail('frameCount', { excluded, reasons, max: maxFrames, message: 'no example left to replay: every example recorded no frames or exceeded the frame, size, view size or sync limit' })
  }
  // 계획의 뷰는 focusSample 예제에서 기록되어야 한다. focusSample 이 빠졌으면 남은 예제 중 하나에서 기록되면 된다
  const focus = plan && Number.isInteger(plan.focusSample) && seenBy.has(plan.focusSample) ? plan.focusSample : null
  const recorded = (id) => (focus !== null ? seenBy.get(focus).has(id) : [...seenBy.values()].some((s) => s.has(id)))
  const missing = views.map((v) => v.id).filter((id) => !recorded(id))
  if (missing.length) return fail('coverage', focus !== null ? { example: focus, missing } : { examples: [...seenBy.keys()], missing })
  pass('outputSame')
  pass('frameCount', { frames: envelopes.map((e) => e.frames.length), excluded })
  pass('recordSchema')
  pass('coverage')
  pass('viewMatch', { unverified: [...unverified] })
  pass('determinism')
  return replayResult(result, checks, runReplayChecks({
    checks: replayChecks, code: solutionCode, insertions: insertions && insertions.insertions, envelopes, examples,
    focusSample: plan && Number.isInteger(plan.focusSample) ? plan.focusSample : null,
    placement: ins.placement ? ins.placement.violations : null,
  }))
}

/* 재생 품질 점검 결과를 게이트 결과로. 위반이 있으면 첫 실패 검사로 soft 실패, 없으면 통과 */
export function replayResult(result, checks, q) {
  checks.push(...q.checks)
  if (!q.violations.length) return result(null)
  const first = q.checks.find((c) => !c.ok).check
  return result(first, { check: first, detail: q.violations }, true)
}

/* 실패한 게이트 C 결과의 첫 위반 코드와 그 뷰 id(신호의 code, viewType 용). 없으면 null */
export function failureCodeOf(g) {
  const d = g && g.repair ? g.repair.detail : null
  if (!d) return null
  const list = Array.isArray(d) ? d : Array.isArray(d.violations) ? d.violations : null
  if (list && list.length) return { code: list[0].code || null, view: list[0].view || null }
  if (Array.isArray(d.missing) && d.missing.length) return { code: null, view: d.missing[0] }
  if (Array.isArray(d.mismatch) && d.mismatch.length) return { code: null, view: d.mismatch[0].id || null }
  return null
}

/*
 * 수정 요청의 failure.detail 문자열. 위반 목록은 REPAIR_VIOLATIONS 개까지 넣고,
 * JSON 이 max 자를 넘으면 위반을 뒤에서부터 통째로 빼며 뺀 수를 omitted 로 적는다.
 */
export function repairDetail(repair, max = 6000) {
  const d = repair ? repair.detail : null
  const fits = (x) => { const s = JSON.stringify(x); return s.length <= max ? s : null }
  const listKey = d && !Array.isArray(d) ? ['violations', 'mismatch', 'missing'].find((k) => Array.isArray(d[k])) : null
  const list = Array.isArray(d) ? d : listKey ? d[listKey] : null
  if (!list) return fits(d) ?? JSON.stringify(d).slice(0, max)
  const total = list.length
  const wrap = (items) => {
    const omitted = total - items.length
    if (Array.isArray(d)) return omitted ? { violations: items, omitted } : items
    return omitted ? { ...d, [listKey]: items, omitted } : { ...d, [listKey]: items }
  }
  for (let k = Math.min(total, REPAIR_VIOLATIONS); k >= 1; k--) {
    const s = fits(wrap(list.slice(0, k)))
    if (s) return s
  }
  // 위반 하나도 들어가지 않으면 그 위반의 문장을 줄인다
  const one = list[0] && typeof list[0] === 'object' ? { ...list[0], message: clip(String(list[0].message || ''), 300) } : list[0]
  return fits(wrap([one])) ?? JSON.stringify(wrap([one])).slice(0, max)
}

// 키트 게이트: 구성 줄 정적 검사(sceneForm, sceneRole), 삽입 목록 검사(mode 'kit'), 예제마다 출력 동일,
// 기록 스키마, 프레임 수, 결정성, 기준 예제 마지막 프레임의 바인딩(sceneBind), 모델이 쓴 구성 요소의 노드(customBuild),
// 대표 자료구조가 움직이는지(sceneRole, sceneMoves).
// 규모 한도, REC_TOO_LARGE, tree 뷰 선언 크기 한도를 넘은 예제와 프레임이 없는 예제는 빼고 남은 예제로 판정한다.
// 통과하면 불변식(claims)을 예제와 무작위 입력으로 따로 실행해 거른다. 그 결과는 판정에 쓰지 않는다.

import { instrument } from '@allgomath/scenekit/trace/insert.js'
import { validateTrace, LIMITS, FATAL_CODES } from '@allgomath/scenekit/trace/schema.js'
import { createReplay } from '@allgomath/scenekit/trace/replay.js'
import { EXAMPLE_TIMEOUT_MS } from './solutionGate.js'
import {
  tracerPrelude, categoriesOf, clip, onlyShapeTooLarge, replayResult,
  INSERT_CHECK, TARGET_FRAMES, REPAIR_VIOLATIONS,
} from './traceGate.js'
import { runReplayChecks } from './replayChecks.js'
import { checkComposition, bindLines, recNamesOf, treeViewsOf } from '@allgomath/scenekit/scene/compose.js'
import { checkClaims } from './claims.js'
import { customLookup, buildCustomScenes } from '@allgomath/scenekit/scene/custom.js'
import { customEnabled } from '../customSetting.js'

// 키트 모드 삽입 위반의 검사 이름. 기존 대응표에 rec 형식 위반을 더한다
export const KIT_INSERT_CHECK = { ...INSERT_CHECK, REC_FORM: 'callForm', REC_NONE: 'callForm' }
const KIT_INSERT_ORDER = ['callForm', 'argPurity', 'position', 'recordSchema']

// sceneMoves 에서 빼는 구성 요소(값 표시만 하는 것)
export const STATIC_COMPONENTS = new Set(['vars', 'text'])
// 움직였다고 보는 최소 변경 프레임 수
export const MIN_CHANGES = 2
// 프레임이 이 수 이상인 실행에서 요구하는 최소 변경 프레임 수
export const LONG_RUN = 8
export const MIN_CHANGES_LONG = 3

/* 예제의 위반이 REC_TOO_LARGE 뿐인가 */
function onlyRecTooLarge(list) {
  return list.length > 0 && list.every((v) => v.code === 'REC_TOO_LARGE')
}

/* required 의 역할마다 legacyType 이 types 에 드는 줄 번호 목록 */
export function roleLines(required, lines) {
  return (Array.isArray(required) ? required : []).map((r) => ({
    role: r.role,
    types: Array.isArray(r.types) ? r.types : [],
    lines: lines.filter((l) => l.comp.legacyType && Array.isArray(r.types) && r.types.includes(l.comp.legacyType)).map((l) => l.line),
  }))
}

/*
 * 봉투 하나에서 구성 줄마다 참조한 이름(또는 '@' 뷰)이 바뀐 프레임 수를 센다.
 * 반환: { sample, frames, views: [{ id, type, frames, changes, valueChanges }] }(eval/harness.js 의 viewStats 와 같은 겉 구조)
 */
export function lineStatsOf(env, lines) {
  const replay = createReplay(env)
  const stats = lines.map((l) => ({ id: `line${l.line}`, type: l.comp.legacyType || l.comp.name, frames: 0, changes: 0, valueChanges: 0 }))
  for (let k = 1; k <= replay.total; k++) {
    const { touched } = replay.at(k)
    lines.forEach((l, j) => {
      if (l.names.some((n) => touched.names.has(n)) || l.views.some((v) => touched.views.has(v))) {
        stats[j].frames++; stats[j].changes++; stats[j].valueChanges++
      }
    })
  }
  return { sample: Number.isInteger(env.meta && env.meta.sample) ? env.meta.sample : null, frames: replay.total, views: stats }
}

/*
 * composition: 서버 단계 산출물({ insertions, notes, scene, notShown, claims })
 * required: [{ role, types }](산출물 봉투의 required). plan 은 focusSample, categories 를 읽는다.
 * ir: 문제 분석 결과. 있으면 claims 를 무작위 입력으로도 검사한다(없으면 예제만).
 * 결과: runTraceGate 와 같은 { ok, failed, checks, warnings, envelopes, code, unverifiedViews, repair, excluded } 에 scene, viewStats, claims 를 더한다.
 * claims 는 통과했고 composition.claims 가 있을 때만 { kept, dropped, inputs }(viz/claims.js 의 summarizeClaims), 그 밖에는 null 이다.
 * custom: 모델이 쓴 구성 요소(kit.custom)를 받을지. 기본은 설정(VITE_AI_CUSTOM, ?custom=). 거짓이면 kit.custom 줄은 SCENE_CALL 이다.
 * kit.custom 줄이 있으면 남은 봉투마다 그 줄의 노드를 sandbox 에서 미리 만들어 env.meta.custom 에 둔다(customBuild 검사).
 * replayChecks: 켤 재생 품질 점검. 다른 검사가 모두 통과한 뒤에만 돌고, 그 점검만 실패하면 결과의 soft 가 참이다(runTraceGate 와 같다).
 */
export async function runKitGate({
  solutionCode, plan, composition, required = [], examples, run, ir = null,
  seed = 'gateK', maxFrames = LIMITS.maxFrames, onProgress = () => {}, custom = customEnabled(), replayChecks = [],
}) {
  const checks = []
  const warnings = []
  const envelopes = []
  const excluded = []
  let code = null
  let scene = null
  let viewStats = []
  let claims = null
  const result = (failed, repair, soft = false) => ({
    ok: !failed, failed: failed || null, checks, warnings, envelopes, code,
    unverifiedViews: [], repair: repair || null, excluded, scene, viewStats, claims, soft,
  })
  const fail = (check, detail) => { checks.push({ check, ok: false, detail }); return result(check, { check, detail }) }
  const pass = (check, detail = null) => checks.push({ check, ok: true, detail })

  const comp = composition || {}
  const insertions = Array.isArray(comp.insertions) ? comp.insertions : []

  // 구성 줄 정적 검사
  const customNames = new Set(custom && Array.isArray(comp.custom) ? comp.custom.filter((c) => c && typeof c.name === 'string').map((c) => c.name) : [])
  const form = checkComposition(comp.scene, { recNames: recNamesOf(insertions), treeViews: treeViewsOf(insertions), lookup: customLookup(custom), customNames })
  if (form.violations.length) return fail('sceneForm', form.violations)
  pass('sceneForm')
  const roles = roleLines(required, form.lines)
  const emptyRoles = roles.filter((r) => !r.lines.length)
  if (emptyRoles.length) {
    return fail('sceneRole', { violations: emptyRoles.map((r) => ({ code: 'ROLE_MISSING', role: r.role, types: r.types, message: `no scene line draws role '${r.role}' (needs one of ${r.types.join(', ')})` })) })
  }

  // binds: 기록 위치 검사(placement)가 반복문 안의 쓰기를 볼 변수. 키트 모드는 뷰가 없으므로 계획의 bind 를 넘긴다
  const binds = (Array.isArray(plan && plan.views) ? plan.views : []).map((v) => v && v.bind).filter((b) => typeof b === 'string')
  const ins = instrument(solutionCode, { insertions, notes: comp.notes, views: [], verify: [] }, { mode: 'kit', binds })
  if (ins.violations.length) {
    const checkOf = (v) => KIT_INSERT_CHECK[v.code] || 'position'
    for (const name of KIT_INSERT_ORDER) {
      const vs = ins.violations.filter((v) => checkOf(v) === name)
      if (vs.length) checks.push({ check: name, ok: false, detail: vs })
      else if (name !== 'recordSchema') checks.push({ check: name, ok: true, detail: null })
    }
    const first = checkOf(ins.violations[0])
    return result(first, { check: first, detail: ins.violations })
  }
  pass('callForm'); pass('argPurity'); pass('position')
  code = ins.code

  for (let i = 0; i < examples.length; i++) {
    const ex = examples[i]
    onProgress({ phase: 'trace', done: i, total: examples.length })
    const plain = await run('js', { code: solutionCode, stdin: ex.input, timeoutMs: EXAMPLE_TIMEOUT_MS, seed })
    const prelude = tracerPrelude({ maxFrames, sample: i })
    const traced = await run('js', { code, stdin: ex.input, timeoutMs: EXAMPLE_TIMEOUT_MS, seed, prelude })
    const env = traced.extra && !traced.extra.collectError ? traced.extra : null
    const list = env && env.violation ? env.violations || [env.violation] : []

    if (env && env.violation && FATAL_CODES.has(env.violation.code)) {
      excluded.push(i)
      warnings.push({ kind: 'frame-limit', example: i, code: env.violation.code })
      continue
    }
    if (onlyRecTooLarge(list) || (list.length && onlyShapeTooLarge(list))) {
      excluded.push(i)
      warnings.push({ kind: 'frame-limit', example: i, code: onlyRecTooLarge(list) ? 'REC_TOO_LARGE' : 'SHAPE_TOO_LARGE' })
      continue
    }
    if (traced.status !== 'ok' || plain.status !== 'ok') {
      return fail('outputSame', { example: i, status: traced.status, plainStatus: plain.status, error: traced.error, output: clip(traced.stdout), expected: clip(plain.stdout) })
    }
    if (traced.stdout !== plain.stdout) {
      return fail('outputSame', { example: i, output: clip(traced.stdout), expected: clip(plain.stdout) })
    }
    if (!env) return fail('recordSchema', { example: i, message: traced.extra && traced.extra.collectError ? traced.extra.collectError : 'no trace returned' })
    if (list.length) return fail('recordSchema', { example: i, violations: list.slice(0, REPAIR_VIOLATIONS) })

    const n = env.frames.length
    if (n < 1) {
      excluded.push(i)
      warnings.push({ kind: 'no-frames', example: i })
      continue
    }
    if (n > maxFrames) return fail('frameCount', { example: i, frames: n, max: maxFrames })
    if (n > TARGET_FRAMES) warnings.push({ kind: 'many-frames', example: i, frames: n })

    const violations = validateTrace(env)
    if (violations.length) return fail('recordSchema', { example: i, violations: violations.slice(0, REPAIR_VIOLATIONS) })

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
    return fail('frameCount', { excluded, reasons, max: maxFrames, message: 'no example left to replay: every example recorded no frames or exceeded the frame, size, record or sync limit' })
  }
  pass('outputSame')
  pass('recordSchema')

  // 기준 예제(focusSample, 빠졌으면 남은 첫 예제)의 마지막 프레임에서 모든 줄이 바인딩되어야 한다
  const focusEnv = (plan && Number.isInteger(plan.focusSample) && envelopes.find((e) => e.meta.sample === plan.focusSample)) || envelopes[0]
  const replay = createReplay(focusEnv)
  const last = replay.at(replay.total)
  const errors = bindLines(form.lines, last.values, last.views).filter((b) => b.error)
  if (errors.length) {
    return fail('sceneBind', {
      example: focusEnv.meta.sample,
      violations: errors.map((b) => ({ code: b.error.code, line: b.line, path: b.error.path ?? null, message: b.error.detail })),
    })
  }
  pass('sceneBind', { example: focusEnv.meta.sample })
  pass('frameCount', { frames: envelopes.map((e) => e.frames.length), excluded })
  pass('determinism')

  // 모델이 쓴 구성 요소: 남은 봉투마다 노드를 미리 만든다
  const customLines = form.lines.filter((l) => l.name === 'custom')
  if (customLines.length) {
    for (const e of envelopes) {
      const b = await buildCustomScenes({ env: e, lines: form.lines, custom: comp.custom, run, seed: `${seed}:custom` })
      if (b.violations.length) return fail('customBuild', { violations: b.violations.slice(0, REPAIR_VIOLATIONS) })
      e.meta.custom = b.scenes
    }
    pass('customBuild', { lines: customLines.map((l) => l.line), built: envelopes.map((e) => e.meta.custom[customLines[0].line].built) })
  }

  viewStats = envelopes.map((e) => lineStatsOf(e, form.lines))
  // 프레임이 LONG_RUN 개 이상인 실행에서는 처음과 끝에만 기록한 구조(변경 2회)를 움직인 것으로 보지 않는다
  const needOf = (s) => (s.frames >= LONG_RUN ? MIN_CHANGES_LONG : MIN_CHANGES)
  const moved = (lineNos) => viewStats.some((s) => s.views.some((v, j) => lineNos.includes(form.lines[j].line) && v.changes >= needOf(s)))
  const HOW = 'record the structure in the same rec call as the loop indexes at every step that writes it, not only before and after the loop'
  if (roles.length) {
    const still = roles.filter((r) => !moved(r.lines))
    if (still.length) {
      return fail('sceneRole', { violations: still.map((r) => ({ code: 'ROLE_STATIC', role: r.role, types: r.types, lines: r.lines, message: `the values drawn for role '${r.role}' change in fewer than ${MIN_CHANGES} frames in every example (fewer than ${MIN_CHANGES_LONG} in a run of ${LONG_RUN} or more frames); ${HOW}` })) })
    }
    pass('sceneRole')
  } else {
    const structural = form.lines.filter((l) => !STATIC_COMPONENTS.has(l.name)).map((l) => l.line)
    if (!moved(structural)) {
      return fail('sceneMoves', { violations: [{ code: 'SCENE_STATIC', lines: structural, message: `no structure line (other than vars and text) has values that change in ${MIN_CHANGES} or more frames (${MIN_CHANGES_LONG} or more in a run of ${LONG_RUN} or more frames); ${HOW}` }] })
    }
    pass('sceneMoves')
  }
  scene = form.lines.map((l) => l.text)
  if (Array.isArray(comp.claims) && comp.claims.length) {
    try {
      claims = await checkClaims({ claims: comp.claims, recNames: recNamesOf(insertions), code, examples, ir, run, seed: `${seed}:claims`, maxFrames })
    } catch {
      claims = null
    }
  }
  return replayResult(result, checks, runReplayChecks({
    checks: replayChecks, code: solutionCode, insertions, envelopes, examples,
    focusSample: focusEnv.meta.sample, composition: { ...comp, scene },
    placement: ins.placement ? ins.placement.violations : null,
  }))
}

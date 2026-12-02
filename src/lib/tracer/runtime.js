// __t 추적 런타임. 계측 코드가 부르는 호출을 검사해 프레임 배열에 쌓고 봉투로 돌려준다.
// Worker 안에서 돈다: schema.js, state.js 만 import 하고 DOM 을 참조하지 않는다.

import {
  SCHEMA_ID, LIMITS, FATAL_CODES, VERB_NAMES, TraceViolation,
  buildViewDecl, mergeViewDecl, buildArgs, violationRecord,
} from './schema.js'
import { initState, applyFrame, applyOp, compareState, syncDiff, VERIFIABLE } from './state.js'

/* 프레임 1개의 직렬화 크기 추정(바이트). 한글 등 비ASCII 는 3바이트로 센다 */
function frameBytes(frame) {
  const s = JSON.stringify(frame)
  let extra = 0
  for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) > 127) extra += 2
  return s.length + extra
}

/*
 * opts: { maxFrames, maxBytes, sample }
 * 반환: { __t, envelope(), error() }.
 * 규모 한도 위반(FATAL_CODES)은 기록을 끝내고, 그 뒤의 호출은 같은 위반을 다시 던진다.
 * 그 밖의 위반은 그 호출만 건너뛰고 (code, 줄)마다 한 번씩 횟수와 함께 모은다(code 마다 maxViolationsPerCode 개).
 */
export function createTracer(opts = {}) {
  const maxFrames = opts.maxFrames ?? LIMITS.maxFrames
  const maxBytes = opts.maxBytes ?? LIMITS.maxBytes
  // 선언 원본(재선언 비교용)과 실제 선언(sync 가 정한 크기를 적은 사본)
  const declared = new Map()
  const declsById = new Map()
  // 뷰별 현재 상태. 기록한 op 를 그때마다 적용한다(sync 의 비교 기준)
  const states = new Map()
  const frames = []
  const verifyResults = new Map()
  const violations = []
  const perCode = new Map()
  const meter = { cells: 0 }
  let bytes = 0
  let line = null
  let group = null
  let fatal = null

  function collect(e, view) {
    const hit = violations.find((v) => v.code === e.code && v.line === line)
    if (hit) { hit.count++; return }
    const n = perCode.get(e.code) || 0
    if (n >= LIMITS.maxViolationsPerCode || violations.length >= LIMITS.maxViolations) return
    perCode.set(e.code, n + 1)
    if (typeof view === 'string' && e.view === undefined) e.view = view
    violations.push({ ...violationRecord(e, frames.length, line), count: 1 })
  }

  function guard(fn) {
    return (...args) => {
      if (fatal) throw fatal
      try {
        return fn(...args)
      } catch (e) {
        const v = e instanceof TraceViolation ? e : new TraceViolation('ERROR', String(e && e.message ? e.message : e))
        if (FATAL_CODES.has(v.code)) {
          fatal = v
          if (!fatal.detail) fatal.detail = {}
          fatal.detail.line = line
          fatal.detail.frame = frames.length
          throw fatal
        }
        collect(v, args[0])
        return undefined
      }
    }
  }

  function pushFrame(frame) {
    const size = frameBytes(frame)
    if (frames.length >= maxFrames) throw new TraceViolation('FRAME_LIMIT', `more than ${maxFrames} frames`)
    if (bytes + size > maxBytes) throw new TraceViolation('TRACE_TOO_LARGE', `trace larger than ${maxBytes} bytes`)
    bytes += size
    frames.push(frame)
  }

  function applyLive(ops) {
    for (const o of ops) {
      const decl = declsById.get(o.args.v)
      applyOp(decl, states.get(o.args.v), o.op.slice(o.op.indexOf('.') + 1), o.args, frames.length)
    }
  }

  /* op 목록을 기록한다. 묶음 안이면 묶음에 넣고, 밖이면 op 1개는 그대로, 2개 이상은 group 프레임 하나로 */
  function emit(ops, fromSync) {
    if (!ops.length) return
    if (group) {
      if (!fromSync && group.calls >= LIMITS.maxGroupOps) {
        throw new TraceViolation('GROUP_TOO_LARGE', `more than ${LIMITS.maxGroupOps} calls between __t.begin and __t.end`)
      }
      if (group.frame.args.ops.length + ops.length > LIMITS.maxSyncOps) {
        throw new TraceViolation('GROUP_TOO_LARGE', `more than ${LIMITS.maxSyncOps} operations between __t.begin and __t.end`)
      }
      if (!fromSync) group.calls++
      group.frame.args.ops.push(...ops)
      applyLive(ops)
      return
    }
    const frame = ops.length === 1 ? ops[0] : { op: 'group', args: { ops } }
    if (line !== null) frame.line = line
    pushFrame(frame)
    applyLive(ops)
  }

  function viewOf(viewId) {
    const decl = declsById.get(viewId)
    if (!decl) throw new TraceViolation('UNKNOWN_VIEW', `view '${viewId}' was not declared with __t.view`)
    return decl
  }

  function record(viewId, verb, positional) {
    const decl = viewOf(viewId)
    const args = buildArgs(decl, verb, positional)
    emit([{ op: `${decl.type}.${verb}`, args }], false)
  }

  function sync(viewId, ...rest) {
    const decl = viewOf(viewId)
    if (rest.length !== 1) throw new TraceViolation('BAD_ARGS', `sync takes 1 argument after the view id, got ${rest.length}`)
    const diff = syncDiff(decl, states.get(viewId), rest[0], meter)
    if (diff.ops.length > LIMITS.maxSyncOps) {
      throw new TraceViolation('GROUP_TOO_LARGE', `sync('${viewId}') changed ${diff.ops.length} cells, more than ${LIMITS.maxSyncOps}`)
    }
    const target = diff.size ? { ...decl, ...diff.size } : decl
    const ops = diff.ops.map(([verb, pos]) => ({ op: `${decl.type}.${verb}`, args: buildArgs(target, verb, pos) }))
    if (group && group.frame.args.ops.length + ops.length > LIMITS.maxSyncOps) {
      throw new TraceViolation('GROUP_TOO_LARGE', `more than ${LIMITS.maxSyncOps} operations between __t.begin and __t.end`)
    }
    if (diff.size) {
      Object.assign(decl, diff.size)
      states.set(viewId, initState(decl))
    }
    emit(ops, true)
  }

  const __t = {
    view: guard((id, type, shape) => {
      const decl = buildViewDecl(id, type, shape)
      if (mergeViewDecl(declared, decl)) {
        const live = { ...decl }
        declsById.set(id, live)
        states.set(id, initState(live))
      }
    }),
    begin: guard(() => {
      if (group) throw new TraceViolation('BAD_GROUP', '__t.begin called again before __t.end')
      group = { frame: { op: 'group', args: { ops: [] } }, calls: 0 }
      if (line !== null) group.frame.line = line
    }),
    end: guard(() => {
      if (!group) throw new TraceViolation('BAD_GROUP', '__t.end without __t.begin')
      const g = group.frame
      group = null
      if (g.args.ops.length) pushFrame(g)
    }),
    sync: guard(sync),
    // 기계가 넣는 줄 표시. 다음 호출의 frame.line 이 된다
    __l: guard((n) => {
      if (!Number.isInteger(n) || n < 0) throw new TraceViolation('BAD_ARGS', '__l takes a line number')
      line = n
    }),
    // 기계가 프로그램 끝에 넣는 뷰 일치 검사. 기록한 프레임을 처음부터 다시 적용해 실제 값과 비교한다
    __verify: guard((id, actual) => {
      const decl = viewOf(id)
      if (!VERIFIABLE.has(decl.type)) return
      const st = initState(decl)
      const only = new Map([[id, decl]])
      const replay = new Map([[id, st]])
      for (let k = 0; k < frames.length; k++) applyFrame(only, replay, frames[k], k)
      const reason = compareState(decl, st, actual)
      verifyResults.set(id, reason ? { id, ok: false, reason } : { id, ok: true })
    }),
  }

  // 동사는 첫 인자인 뷰 id 로 유형을 찾아 그 유형의 동사로 기록한다
  for (const verb of VERB_NAMES) {
    __t[verb] = guard((viewId, ...rest) => record(viewId, verb, rest))
  }
  Object.freeze(__t)

  function envelope() {
    const views = [...declsById.values()]
    const verified = [...verifyResults.values()]
    const meta = {
      schema: SCHEMA_ID,
      views,
      frameCount: frames.length,
      // 대조하지 못한 뷰(대조 호출이 없거나 대조할 수 없는 유형). 불일치는 verify 에 ok:false 로 남는다
      unverifiedViews: views.filter((v) => !verifyResults.has(v.id)).map((v) => v.id),
      verify: verified,
    }
    if (opts.sample !== undefined) meta.sample = opts.sample
    const list = violations.slice()
    if (group) list.push({ code: 'BAD_GROUP', message: '__t.begin without __t.end', frame: frames.length, line: group.frame.line ?? null, count: 1 })
    if (fatal) list.unshift({ ...violationRecord(fatal, fatal.detail?.frame ?? null, fatal.detail?.line ?? null), count: 1 })
    if (!list.length) return { meta, frames }
    // violation 은 첫 위반(규모 한도가 있으면 그것), violations 는 모은 위반 전부
    return { meta, frames, violation: list[0], violations: list }
  }

  return { __t, envelope, error: () => fatal || null }
}

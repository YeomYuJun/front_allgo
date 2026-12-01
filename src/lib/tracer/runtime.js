// __t 추적 런타임. 계측 코드가 부르는 호출을 검사해 프레임 배열에 쌓고 봉투로 돌려준다.
// Worker 안에서 돈다: schema.js, state.js 만 import 하고 DOM 을 참조하지 않는다.

import {
  SCHEMA_ID, LIMITS, VERB_NAMES, TraceViolation,
  buildViewDecl, mergeViewDecl, buildArgs, violationRecord,
} from './schema.js'
import { initState, applyFrame, compareState, VERIFIABLE } from './state.js'

/* 프레임 1개의 직렬화 크기 추정(바이트). 한글 등 비ASCII 는 3바이트로 센다 */
function frameBytes(frame) {
  const s = JSON.stringify(frame)
  let extra = 0
  for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) > 127) extra += 2
  return s.length + extra
}

/*
 * opts: { maxFrames, maxBytes, sample }
 * 반환: { __t, envelope(), error() }. 첫 위반 뒤의 호출은 같은 위반을 다시 던진다
 * (풀이 코드의 try/catch 가 위반을 삼켜도 error() 와 envelope 에 남는다).
 */
export function createTracer(opts = {}) {
  const maxFrames = opts.maxFrames ?? LIMITS.maxFrames
  const maxBytes = opts.maxBytes ?? LIMITS.maxBytes
  const declsById = new Map()
  const frames = []
  const verifyResults = new Map()
  let bytes = 0
  let line = null
  let group = null
  let failure = null

  function guard(fn) {
    return (...args) => {
      if (failure) throw failure
      try {
        return fn(...args)
      } catch (e) {
        failure = e instanceof TraceViolation ? e : new TraceViolation('ERROR', String(e && e.message ? e.message : e))
        if (!failure.detail) failure.detail = {}
        failure.detail.line = line
        failure.detail.frame = frames.length
        throw failure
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

  function record(viewId, verb, positional) {
    const decl = declsById.get(viewId)
    if (!decl) throw new TraceViolation('UNKNOWN_VIEW', `view '${viewId}' was not declared with __t.view`)
    const args = buildArgs(decl, verb, positional)
    const op = { op: `${decl.type}.${verb}`, args }
    if (group) {
      if (group.args.ops.length >= LIMITS.maxGroupOps) {
        throw new TraceViolation('GROUP_TOO_LARGE', `more than ${LIMITS.maxGroupOps} calls between __t.begin and __t.end`)
      }
      group.args.ops.push(op)
      return
    }
    if (line !== null) op.line = line
    pushFrame(op)
  }

  const __t = {
    view: guard((id, type, shape) => {
      const decl = buildViewDecl(id, type, shape)
      mergeViewDecl(declsById, decl)
    }),
    begin: guard(() => {
      if (group) throw new TraceViolation('BAD_GROUP', '__t.begin called again before __t.end')
      group = { op: 'group', args: { ops: [] } }
      if (line !== null) group.line = line
    }),
    end: guard(() => {
      if (!group) throw new TraceViolation('BAD_GROUP', '__t.end without __t.begin')
      const g = group
      group = null
      if (g.args.ops.length) pushFrame(g)
    }),
    // 기계가 넣는 줄 표시. 다음 호출의 frame.line 이 된다
    __l: guard((n) => {
      if (!Number.isInteger(n) || n < 0) throw new TraceViolation('BAD_ARGS', '__l takes a line number')
      line = n
    }),
    // 기계가 프로그램 끝에 넣는 뷰 일치 검사. 불일치는 예외가 아니라 결과로 남긴다
    __verify: guard((id, actual) => {
      const decl = declsById.get(id)
      if (!decl) throw new TraceViolation('UNKNOWN_VIEW', `view '${id}' was not declared with __t.view`)
      if (!VERIFIABLE.has(decl.type)) return
      const st = initState(decl)
      const only = new Map([[id, decl]])
      const states = new Map([[id, st]])
      for (let k = 0; k < frames.length; k++) applyFrame(only, states, frames[k], k)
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
    let violation = failure ? violationRecord(failure, failure.detail?.frame ?? null, failure.detail?.line ?? null) : null
    if (!violation && group) violation = { code: 'BAD_GROUP', message: '__t.begin without __t.end', frame: frames.length, line: group.line ?? null }
    return violation ? { meta, frames, violation } : { meta, frames }
  }

  return { __t, envelope, error: () => failure }
}

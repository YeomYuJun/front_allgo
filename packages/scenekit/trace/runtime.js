// __t 추적 런타임. 계측 코드가 부르는 호출을 검사해 프레임 배열에 쌓고 봉투로 돌려준다.
// Worker 안에서 돈다: schema.js, state.js 만 import 하고 DOM 을 참조하지 않는다.

import {
  SCHEMA_ID, LIMITS, FATAL_CODES, VERB_NAMES, TraceViolation, REC_NAME, WHY_KEY, FROM_KEY, normalizeWhy,
  buildViewDecl, mergeViewDecl, buildArgs, violationRecord,
} from './schema.js'
import {
  initState, applyFrame, applyOp, isNoOp, compareState, syncDiff, VERIFIABLE,
  normalizeRecValue, resolveRecKind, recEntry, EMPTY_REFS,
} from './state.js'

/* 프레임 1개의 직렬화 크기 추정(바이트). 한글 등 비ASCII 는 3바이트로 센다 */
function frameBytes(frame) {
  const s = JSON.stringify(frame)
  let extra = 0
  for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) > 127) extra += 2
  return s.length + extra
}

/*
 * 불변식 claims: [{ expr, names }] 를 names 만 매개변수로 받는 함수로 만든다.
 * 반환: [{ fn, names, checked, failed, first, error }]. 만들지 못한 식은 failed 로 시작한다
 */
function compileClaims(list) {
  return (Array.isArray(list) ? list : []).map((c) => {
    const names = Array.isArray(c && c.names) ? c.names.filter((n) => REC_NAME.test(n)) : []
    const out = { fn: null, names, checked: 0, failed: false, first: null, error: null }
    try {
      out.fn = new Function(...names, `"use strict"; return (${String(c && c.expr)});`)
    } catch (e) {
      out.failed = true
      out.error = String(e && e.message ? e.message : e).slice(0, 200)
    }
    return out
  })
}

/*
 * opts: { maxFrames, maxBytes, sample, claims }
 * claims 가 있으면 rec 값이 기록된 프레임마다 식을 평가해 meta.claims 에 결과를 남긴다.
 * 식의 예외와 거짓은 기록과 위반에 영향을 주지 않는다.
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
  // __t.rec 값 저장소: 이름 -> { kind, value }(기록 순서). kind 가 null 이면 빈 배열만 기록한 이름
  const recValues = new Map()
  // 참조 구조의 객체 번호표. 같은 객체가 프레임과 rec 이름 사이에 같은 번호를 갖는다
  const refIds = { map: new WeakMap(), next: 0 }
  const frames = []
  // 프레임을 한 번이라도 낸 뷰 id 와 기록 자리(줄)
  const seenViews = new Set()
  const seenLines = new Set()
  const verifyResults = new Map()
  const violations = []
  const perCode = new Map()
  const meter = { cells: 0 }
  let bytes = 0
  let line = null
  let group = null
  let fatal = null
  const claims = compileClaims(opts.claims)
  let claimsDirty = false

  /* 살아 있는 식마다 지금 값으로 평가한다. 참조한 이름 중 기록되지 않은 것이 있으면 건너뛴다 */
  function checkClaims() {
    for (const c of claims) {
      if (c.failed || !c.names.every((n) => recValues.has(n))) continue
      c.checked++
      let ok = false
      try {
        ok = !!c.fn(...c.names.map((n) => recValues.get(n).value))
      } catch (e) {
        c.error = String(e && e.message ? e.message : e).slice(0, 200)
      }
      if (!ok) {
        c.failed = true
        c.first = { frame: frames.length, line }
      }
    }
  }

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
      // rec 값은 rec() 가 emit 성공 뒤 저장소에 넣는다
      if (o.op === 'rec') continue
      const decl = declsById.get(o.args.v)
      applyOp(decl, states.get(o.args.v), o.op.slice(o.op.indexOf('.') + 1), o.args, frames.length)
    }
  }

  /* op 목록을 기록한다. 묶음 안이면 묶음에 넣고, 밖이면 op 1개는 그대로, 2개 이상은 group 프레임 하나로 */
  /* why: 이 기록의 근거({ text, from }) 또는 null. 프레임(묶음 안이면 묶음 프레임)의 why 가 된다. 묶음 안에서 여러 번 주면 마지막 것이 남는다 */
  function emit(ops, fromSync, why = null) {
    if (!ops.length) return
    if (group) {
      if (why) group.frame.why = why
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
    if (why) frame.why = why
    pushFrame(frame)
    markSeen(ops, line)
    applyLive(ops)
  }

  /* 프레임을 낸 뷰와 기록 자리(줄)를 적어 둔다. record 가 상태를 바꾸지 않는 기록을 뺄 때 본다 */
  function markSeen(ops, at) {
    for (const o of ops) if (o.args && o.args.v !== undefined) seenViews.add(o.args.v)
    if (at !== null && at !== undefined) seenLines.add(at)
  }

  function viewOf(viewId) {
    const decl = declsById.get(viewId)
    if (!decl) throw new TraceViolation('UNKNOWN_VIEW', `view '${viewId}' was not declared with __t.view`)
    return decl
  }

  function record(viewId, verb, positional) {
    const decl = viewOf(viewId)
    const args = buildArgs(decl, verb, positional)
    // 뷰 상태를 바꾸지 않는 기록(같은 값의 scalars, 같은 자리의 pointer, 이미 있는 정점의 재선언 등. 판정은 state.js 의 isNoOp)은 프레임을 내지 않는다.
    // 재생에서 그 프레임은 직전과 같은 장면의 단계가 된다. __t.rec 과 sync 는 이미 달라진 값만 기록한다.
    // 그 뷰의 첫 프레임과 그 기록 자리의 첫 프레임은 그대로 낸다(게이트의 coverage 와 실행되지 않는 기록 점검이 프레임 유무로 판정한다).
    // begin 과 end 사이의 기록은 빼지 않는다
    if (!group && line !== null && seenLines.has(line) && seenViews.has(viewId) && isNoOp(decl, states.get(viewId), verb, args)) return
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

  /* __t.rec({ 이름: 값, ... }): 직전 기록과 달라진 이름만 rec 프레임 하나로 기록한다.
     값 위반(REC_VALUE, REC_KIND, REC_TOO_LARGE)은 그 이름만 건너뛴다 */
  function rec(obj, ...rest) {
    if (rest.length || !obj || typeof obj !== 'object' || Array.isArray(obj)) {
      throw new TraceViolation('BAD_ARGS', '__t.rec takes one object of name: value')
    }
    const set = {}
    const pending = []
    let added = 0
    // __why, __from 은 값이 아니라 이 기록의 근거다. 프레임이 나갈 때만 프레임의 why 로 붙는다
    const why = normalizeWhy(obj[WHY_KEY], obj[FROM_KEY])
    for (const name of Object.keys(obj)) {
      if (name === WHY_KEY || name === FROM_KEY) continue
      try {
        if (!REC_NAME.test(name)) throw new TraceViolation('REC_FORM', `rec name '${name}' must match ${REC_NAME.source}`)
        const prev = recValues.get(name)
        if (!prev && recValues.size + added >= LIMITS.maxRecNames) {
          throw new TraceViolation('REC_TOO_LARGE', `rec '${name}': at most ${LIMITS.maxRecNames} names`)
        }
        let next = normalizeRecValue(obj[name], name, refIds, !!prev && prev.kind === 'refs')
        // 참조 구조는 비어 있을 때 null 이나 빈 배열로 기록된다. refs 이름의 그런 값은 빈 구조로, null 뒤의 첫 구조는 refs 로 받는다
        const hollow = (next.kind === 'scalar' && next.value === null) || next.kind === null
        if (prev && prev.kind === 'refs' && hollow) next = { kind: 'refs', value: EMPTY_REFS }
        // 다른 객체를 가리키기 전의 노드 하나는 dict 로 기록된다. 그 뒤의 첫 구조도 refs 로 받는다
        const before = prev && next.kind === 'refs' && ((prev.kind === 'scalar' && prev.value === null) || prev.kind === 'dict')
        const kind = resolveRecKind(prev && !before ? prev.kind : undefined, next.kind, name)
        const diff = recEntry(prev, kind, next.value, meter)
        if (!prev) added++
        if (diff) {
          set[name] = diff.e
          pending.push([name, { kind, value: next.value }])
        }
      } catch (e) {
        const v = e instanceof TraceViolation ? e : new TraceViolation('ERROR', String(e && e.message ? e.message : e))
        if (FATAL_CODES.has(v.code)) throw v
        collect(v)
      }
    }
    if (!pending.length) return
    emit([{ op: 'rec', args: { set } }], false, why)
    for (const [name, next] of pending) recValues.set(name, next)
    if (claims.length) {
      if (group) claimsDirty = true
      else checkClaims()
    }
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
      if (g.args.ops.length) {
        pushFrame(g)
        markSeen(g.args.ops, Number.isInteger(g.line) ? g.line : null)
      }
      if (claimsDirty) { claimsDirty = false; checkClaims() }
    }),
    sync: guard(sync),
    rec: guard(rec),
    // 기계가 넣는 줄 표시. 다음 호출의 frame.line 이 된다
    __l: guard((n) => {
      if (!Number.isInteger(n) || n < 0) throw new TraceViolation('BAD_ARGS', '__l takes a line number')
      line = n
    }),
    // 기계가 call 을 넣은 함수 본문 앞뒤에 넣는 쌍. __depth 는 지금 열린 호출 수, __leave 는 그 수가 될 때까지 ret 을 기록한다
    __depth: (id) => {
      const st = states.get(id)
      return st && Array.isArray(st.callStack) ? st.callStack.length : 0
    },
    __leave: guard((id, depth) => {
      const st = states.get(id)
      if (!st || !Array.isArray(st.callStack)) return
      for (let n = st.callStack.length; n > depth && st.callStack.length === n; n--) record(id, 'ret', [])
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
    if (recValues.size) meta.names = [...recValues].map(([name, x]) => ({ name, kind: x.kind ?? 'list' }))
    if (opts.sample !== undefined) meta.sample = opts.sample
    if (claims.length) meta.claims = claims.map((c) => ({ checked: c.checked, failed: c.failed, first: c.first, error: c.error }))
    const list = violations.slice()
    if (group) list.push({ code: 'BAD_GROUP', message: '__t.begin without __t.end', frame: frames.length, line: group.frame.line ?? null, count: 1 })
    if (fatal) list.unshift({ ...violationRecord(fatal, fatal.detail?.frame ?? null, fatal.detail?.line ?? null), count: 1 })
    if (!list.length) return { meta, frames }
    // violation 은 첫 위반(규모 한도가 있으면 그것), violations 는 모은 위반 전부
    return { meta, frames, violation: list[0], violations: list }
  }

  return { __t, envelope, error: () => fatal || null }
}

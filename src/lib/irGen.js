// agm-ir/1 의 입력 문법(vars, input, multiTest, structure)을 해석하는 검사기와 생성기.
// 정수는 BigInt 로 다루고, 난수는 정수 연산만 쓰는 시드 PRNG 라 기기마다 같은 입력열이 나온다.

export const MAX_INPUT_BYTES = 20 * 1024 * 1024
export const STRESS_LADDER = [0.0002, 0.001, 0.005]

export class IrError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'IrError'
    this.code = code
  }
}

// ---------- 식: 정수 리터럴, 변수 이름, + - * /, 괄호 ----------

const exprCache = new Map()

function tokenizeExpr(src) {
  const out = []
  const re = /\s*(?:(\d+)|([A-Za-z_][A-Za-z0-9_]*)|([-+*/()]))/y
  let i = 0
  const s = String(src)
  while (i < s.length) {
    if (/^\s*$/.test(s.slice(i))) break
    re.lastIndex = i
    const m = re.exec(s)
    if (!m) throw new IrError('BAD_EXPR', `cannot parse expression "${s}" at ${i}`)
    if (m[1] != null) out.push({ t: 'num', v: BigInt(m[1]) })
    else if (m[2] != null) out.push({ t: 'id', v: m[2] })
    else out.push({ t: 'op', v: m[3] })
    i = re.lastIndex
  }
  return out
}

export function parseExpr(src) {
  const key = String(src)
  if (exprCache.has(key)) return exprCache.get(key)
  const toks = tokenizeExpr(key)
  let p = 0
  const peek = () => toks[p]
  function primary() {
    const t = toks[p++]
    if (!t) throw new IrError('BAD_EXPR', `unexpected end in "${key}"`)
    if (t.t === 'num') return { k: 'num', v: t.v }
    if (t.t === 'id') return { k: 'id', v: t.v }
    if (t.v === '-') return { k: 'neg', a: primary() }
    if (t.v === '(') {
      const e = sum()
      if (!peek() || peek().v !== ')') throw new IrError('BAD_EXPR', `missing ) in "${key}"`)
      p++
      return e
    }
    throw new IrError('BAD_EXPR', `unexpected "${t.v}" in "${key}"`)
  }
  function product() {
    let a = primary()
    while (peek() && (peek().v === '*' || peek().v === '/')) {
      const op = toks[p++].v
      a = { k: op, a, b: primary() }
    }
    return a
  }
  function sum() {
    let a = product()
    while (peek() && (peek().v === '+' || peek().v === '-')) {
      const op = toks[p++].v
      a = { k: op, a, b: product() }
    }
    return a
  }
  if (!toks.length) throw new IrError('BAD_EXPR', 'empty expression')
  const ast = sum()
  if (p !== toks.length) throw new IrError('BAD_EXPR', `trailing tokens in "${key}"`)
  exprCache.set(key, ast)
  return ast
}

export function exprVars(src, acc = new Set()) {
  const walk = (n) => {
    if (n.k === 'id') acc.add(n.v)
    if (n.a) walk(n.a)
    if (n.b) walk(n.b)
  }
  walk(parseExpr(src))
  return acc
}

function evalAst(n, env) {
  switch (n.k) {
    case 'num': return n.v
    case 'id': {
      const v = env[n.v]
      if (v === undefined) throw new IrError('UNBOUND', `variable ${n.v} is used before it is read`)
      if (typeof v === 'bigint') return v
      if (typeof v === 'number' && Number.isInteger(v)) return BigInt(v)
      throw new IrError('BAD_EXPR', `variable ${n.v} is not an integer`)
    }
    case 'neg': return -evalAst(n.a, env)
    case '+': return evalAst(n.a, env) + evalAst(n.b, env)
    case '-': return evalAst(n.a, env) - evalAst(n.b, env)
    case '*': return evalAst(n.a, env) * evalAst(n.b, env)
    case '/': {
      const d = evalAst(n.b, env)
      if (d === 0n) throw new IrError('BAD_EXPR', 'division by zero')
      return evalAst(n.a, env) / d
    }
  }
  throw new IrError('BAD_EXPR', 'bad node')
}

export function evalExpr(src, env) {
  if (typeof src === 'number') {
    if (!Number.isFinite(src)) throw new IrError('BAD_EXPR', 'non-finite number')
    return BigInt(Math.trunc(src))
  }
  const s = String(src).trim()
  if (/^[+-]?\d+$/.test(s)) return BigInt(s)
  if (/^[+-]?\d+(\.\d+)?e[+-]?\d+$/i.test(s)) return BigInt(Math.trunc(Number(s)))
  return evalAst(parseExpr(s), env)
}

// ---------- 시드 PRNG (cyrb128 + sfc32) ----------

function hashSeed(seed) {
  const s = String(seed)
  let h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762
  for (let i = 0; i < s.length; i++) {
    const k = s.charCodeAt(i)
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067)
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233)
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213)
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179)
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067)
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233)
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213)
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179)
  return [(h1 ^ h2 ^ h3 ^ h4) >>> 0, (h2 ^ h1) >>> 0, (h3 ^ h1) >>> 0, (h4 ^ h1) >>> 0]
}

export function createRng(seed) {
  let [a, b, c, d] = hashSeed(seed)
  const u32 = () => {
    const t = (((a + b) | 0) + d) | 0
    d = (d + 1) | 0
    a = b ^ (b >>> 9)
    b = (c + (c << 3)) | 0
    c = (c << 21) | (c >>> 11)
    c = (c + t) | 0
    return t >>> 0
  }
  for (let i = 0; i < 12; i++) u32()
  // [lo, hi] 정수(BigInt) 균등 추출
  const big = (lo, hi) => {
    if (hi < lo) throw new IrError('EMPTY_RANGE', `empty range [${lo}, ${hi}]`)
    const span = hi - lo + 1n
    if (span <= 0x100000000n) return lo + (BigInt(u32()) % span)
    let r = 0n
    let bits = 0n
    while ((1n << bits) < span * 256n) { r = (r << 32n) | BigInt(u32()); bits += 32n }
    return lo + (r % span)
  }
  const int = (lo, hi) => Number(big(BigInt(lo), BigInt(hi)))
  const real = () => (u32() * 4294967296 + u32()) / 18446744073709551616
  return { u32, big, int, real }
}

export function deriveSeed(problemHash, index) {
  return `${problemHash}:${index}`
}

// ---------- IR 정리 ----------

function varTable(ir) {
  const t = new Map()
  for (const v of ir.vars || []) t.set(v.name, v)
  return t
}

function walkItems(items, fn) {
  for (const it of items || []) {
    fn(it)
    if (it && Array.isArray(it.body)) walkItems(it.body, fn)
  }
}

// 배열 토큰의 len 표기. "N" 은 공백으로 나눈 N 개, "until(-1, N)" 은 끝 표시 -1 까지 N 개 이하,
// "bracket(n)" 은 "[a,b,c]" 한 토큰에 n 개, "rest(max)" 는 그 줄의 남은 토큰 max 개 이하(줄의 마지막 토큰에만).
// 서버 pipeline/normalize.ts 의 ARRAY_LEN 과 같은 규칙이다
const LEN_UNTIL = /^\s*until\s*\(\s*([^\s,()]+)\s*,\s*(.+?)\s*\)\s*$/i
const LEN_BRACKET = /^\s*bracket\s*\(\s*(.+?)\s*\)\s*$/i
const LEN_REST = /^\s*rest\s*\(\s*(.+?)\s*\)\s*$/i
const LEN_CALL = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*\((.*)\)\s*$/

// 결과: { kind: 'plain' | 'until' | 'bracket' | 'rest', expr, marker }. 읽지 못하는 표기는 IrError
export function parseArrayLen(len) {
  if (typeof len === 'number') return { kind: 'plain', expr: len, marker: null }
  const s = String(len)
  let m = LEN_UNTIL.exec(s)
  if (m) return { kind: 'until', expr: m[2], marker: m[1] }
  m = LEN_BRACKET.exec(s)
  if (m) return { kind: 'bracket', expr: m[1], marker: null }
  m = LEN_REST.exec(s)
  if (m) return { kind: 'rest', expr: m[1], marker: null }
  m = LEN_CALL.exec(s)
  if (m) {
    const name = m[1].toLowerCase()
    const need = name === 'until' ? 'until(marker, max)' : name === 'bracket' ? 'bracket(count)' : name === 'rest' ? 'rest(max)'
      : 'an expression, until(marker, max), bracket(count) or rest(max)'
    throw new IrError('BAD_EXPR', `array length "${s}" must be ${need}`)
  }
  return { kind: 'plain', expr: s, marker: null }
}

// multiTest 의 표기. countVar 가 변수 이름이면 테스트 수 변수를 읽는 방식, "until(0 0)" 이면 그 줄이 나올 때까지 테스트를 반복하는 방식.
// 결과: { kind: 'count', countVar } | { kind: 'until', marker: [토큰...] } | null(multiTest 없음). 빈 끝 줄은 IrError
const MULTI_UNTIL = /^\s*until\s*\((.*)\)\s*$/i
export function parseMultiTest(ir) {
  const mt = ir && ir.multiTest
  if (!mt || typeof mt !== 'object' || mt.countVar == null || mt.countVar === '') return null
  const m = MULTI_UNTIL.exec(String(mt.countVar))
  if (!m) return { kind: 'count', countVar: mt.countVar }
  const marker = m[1].trim().split(/\s+/).filter(Boolean)
  if (!marker.length) throw new IrError('BAD_EXPR', 'multiTest.countVar "until()" needs the end line tokens, for example until(0 0)')
  return { kind: 'until', marker }
}

// 줄 하나만 차지하는 string 변수이고 charset 에 공백이 있으면 그 줄 전체(앞뒤 공백 제외)를 한 값으로 읽는다
function wholeLineVar(item, vars) {
  if (!item || !Array.isArray(item.line) || item.line.length !== 1 || typeof item.line[0] !== 'string') return null
  const v = vars.get(item.line[0])
  return v && v.type === 'string' && v.charset != null && v.charset !== '' && parseCharset(v.charset).includes(' ') ? v : null
}

// 다른 변수의 반복 횟수, 배열 길이, 문자열 길이로 쓰이는 변수(개수 변수) 이름 집합.
export function countVars(ir) {
  const acc = new Set()
  const vars = varTable(ir)
  walkItems(ir.input, (it) => {
    if (it.repeat != null) exprVars(it.repeat, acc)
    for (const tok of it.line || []) {
      if (!tok || typeof tok !== 'object' || tok.len == null) continue
      // 읽지 못하는 len 은 게이트 A 의 스키마 검사가 따로 알린다
      try { exprVars(parseArrayLen(tok.len).expr, acc) } catch { /* skip */ }
    }
  })
  for (const v of vars.values()) {
    if (v.type === 'string') {
      for (const b of [v.min, v.max]) if (typeof b === 'string' && !isNumericLiteral(b)) exprVars(b, acc)
    }
  }
  let multi = null
  try { multi = parseMultiTest(ir) } catch { /* 게이트 A 의 스키마 검사가 따로 알린다 */ }
  if (multi && multi.kind === 'count') acc.add(multi.countVar)
  // 그래프 구조의 정점 수 변수는 간선 끝점의 상한으로만 쓰여도 개수 변수로 넣어 간선 수와 함께 줄인다.
  const plan = graphPlan(ir)
  if (plan) acc.add(plan.nVar)
  for (const name of [...acc]) if (!vars.has(name)) acc.delete(name)
  return acc
}

// multiTest 가 있으면 [countVar 줄, 테스트 하나의 항목들] 로 나눈다. input 이 countVar 줄로 시작하면 그 줄을 뺀다.
// 끝 줄 방식이면 until 에 끝 줄 토큰을 담고 input 전체가 테스트 하나다
function splitMulti(ir) {
  const items = ir.input || []
  const multi = parseMultiTest(ir)
  if (!multi) return { countVar: null, until: null, body: items }
  if (multi.kind === 'until') return { countVar: null, until: multi.marker, body: items }
  const mt = multi.countVar
  const first = items[0]
  if (first && Array.isArray(first.line) && first.line.length === 1 && first.line[0] === mt) {
    return { countVar: mt, until: null, body: items.slice(1) }
  }
  return { countVar: mt, until: null, body: items }
}

function parseCharset(cs) {
  const s = cs == null || cs === '' ? 'a-z' : String(cs)
  const out = []
  for (let i = 0; i < s.length; i++) {
    if (i + 2 < s.length && s[i + 1] === '-') {
      const a = s.charCodeAt(i), b = s.charCodeAt(i + 2)
      for (let c = Math.min(a, b); c <= Math.max(a, b); c++) out.push(String.fromCharCode(c))
      i += 2
    } else out.push(s[i])
  }
  return [...new Set(out)]
}

function isNumericLiteral(b) {
  return typeof b === 'number' || /^[+-]?\d+(\.\d+)?(e[+-]?\d+)?$/i.test(String(b).trim())
}

function realBound(b, env) {
  if (typeof b === 'number') return b
  if (isNumericLiteral(b)) return Number(b)
  return Number(evalExpr(b, env))
}

function intBounds(v, env) {
  const lo = v.min == null ? 0n : evalExpr(v.min, env)
  const hi = v.max == null ? lo : evalExpr(v.max, env)
  return [lo, hi]
}

// 끝 줄 방식 multiTest 에서 만드는 테스트 수의 상한(서버 normalize.ts 의 TEST_COUNT_MAX 와 같다)
export const UNTIL_TESTS_MAX = 5

// 줄인 상한의 하한. 상한이 작은 문제(N <= 20 등)에서 비율만 곱하면 개수가 전부 최솟값이 된다.
export const SCALE_FLOOR = 8n
// values: 'scaled' 일 때 값 변수가 하한 위로 가질 수 있는 최대 폭
export const VALUE_SPAN_CAP = 1000n
const minBig = (a, b) => (a < b ? a : b)

function scaledHi(lo, hi, scale) {
  if (scale >= 1 || hi <= lo) return hi
  const k = BigInt(Math.max(0, Math.round(scale * 1e9)))
  const scaled = lo + ((hi - lo) * k) / 1000000000n
  const floor = hi < SCALE_FLOOR ? hi : lo > SCALE_FLOOR ? lo : SCALE_FLOOR
  return scaled > floor ? scaled : floor
}

// ---------- 검사기 ----------

function fail(lineNo, tokenIdx, message) {
  return { ok: false, error: { line: lineNo, token: tokenIdx, message } }
}

function checkToken(v, raw, env, lineNo, ti) {
  if (!v) return fail(lineNo, ti, 'unknown variable')
  if (v.type === 'int') {
    if (!/^[+-]?\d+$/.test(raw)) return fail(lineNo, ti, `${v.name}: "${raw.slice(0, 40)}" is not an integer`)
    const x = BigInt(raw)
    const [lo, hi] = intBounds(v, env)
    if (x < lo || x > hi) return fail(lineNo, ti, `${v.name}=${raw} is outside [${lo}, ${hi}]`)
    return { ok: true, value: x }
  }
  if (v.type === 'real') {
    if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(raw)) return fail(lineNo, ti, `${v.name}: "${raw.slice(0, 40)}" is not a number`)
    const x = Number(raw)
    const lo = v.min == null ? -Infinity : realBound(v.min, env)
    const hi = v.max == null ? Infinity : realBound(v.max, env)
    if (x < lo || x > hi) return fail(lineNo, ti, `${v.name}=${raw} is outside [${lo}, ${hi}]`)
    return { ok: true, value: x }
  }
  if (v.type === 'char' || v.type === 'string') {
    if (v.type === 'char' && [...raw].length !== 1) return fail(lineNo, ti, `${v.name}: "${raw.slice(0, 40)}" is not a single character`)
    if (v.type === 'string') {
      const [lo, hi] = intBounds(v, env)
      const n = BigInt([...raw].length)
      if (n < lo || n > hi) return fail(lineNo, ti, `${v.name}: length ${n} is outside [${lo}, ${hi}]`)
    }
    if (v.charset != null && v.charset !== '') {
      const allowed = new Set(parseCharset(v.charset))
      for (const ch of raw) if (!allowed.has(ch)) return fail(lineNo, ti, `${v.name}: character "${ch}" is not in ${v.charset}`)
    }
    return { ok: true, value: raw }
  }
  return fail(lineNo, ti, `${v.name}: unknown type ${v.type}`)
}

// text 가 IR 입력 문법과 변수 범위에 맞는지 검사한다. 빈 줄은 건너뛴다.
// 결과: { ok, error: { line, token, message } | undefined, values, maxSeen }
export function validate(ir, text) {
  const vars = varTable(ir)
  const lines = []
  String(text == null ? '' : text).replace(/\r\n?/g, '\n').split('\n').forEach((l, i) => {
    if (l.trim() !== '') lines.push({ no: i + 1, toks: l.trim().split(/\s+/), text: l.trim() })
  })
  let li = 0
  const env = {}
  const maxSeen = {}
  const note = (name, val) => {
    env[name] = val
    if (typeof val === 'bigint' && (maxSeen[name] === undefined || val > maxSeen[name])) maxSeen[name] = val
  }

  function readLine(item) {
    if (li >= lines.length) return fail(lines.length ? lines[lines.length - 1].no + 1 : 1, 0, 'input ended early')
    const { no, toks, text } = lines[li++]
    const whole = wholeLineVar(item, vars)
    if (whole) {
      const r = checkToken(whole, text, env, no, 0)
      if (!r.ok) return r
      note(whole.name, r.value)
      return { ok: true }
    }
    let ti = 0
    for (const tok of item.line) {
      if (typeof tok === 'string') {
        if (ti >= toks.length) return fail(no, ti, `expected ${tok}, line ended`)
        const r = checkToken(vars.get(tok), toks[ti], env, no, ti)
        if (!r.ok) return r
        note(tok, r.value)
        ti++
        continue
      }
      const v = vars.get(tok.array)
      const seenArr = (val) => {
        if (typeof val === 'bigint' && (maxSeen[tok.array] === undefined || val > maxSeen[tok.array])) maxSeen[tok.array] = val
      }
      let spec
      try { spec = parseArrayLen(tok.len) } catch (e) { return fail(no, ti, e.message) }
      // 끝 표시 배열: 끝 표시 토큰이 나올 때까지 max 개 이하
      const marker = spec.marker
      if (spec.kind === 'until') {
        let cap
        try { cap = evalExpr(spec.expr, env) } catch (e) { return fail(no, ti, e.message) }
        let k = 0n
        for (;;) {
          if (ti >= toks.length) return fail(no, ti, `${tok.array}: line ended before ${marker}`)
          if (toks[ti] === marker) { ti++; break }
          if (k >= cap) return fail(no, ti, `${tok.array}: more than ${cap} values before ${marker}`)
          const r = checkToken(v, toks[ti], env, no, ti)
          if (!r.ok) return r
          seenArr(r.value)
          k++
          ti++
        }
        continue
      }
      // 줄 나머지 배열: 남은 토큰 전부, max 개 이하
      if (spec.kind === 'rest') {
        let cap
        try { cap = evalExpr(spec.expr, env) } catch (e) { return fail(no, ti, e.message) }
        if (BigInt(toks.length - ti) > cap) return fail(no, ti, `${tok.array}: more than ${cap} values left on the line`)
        while (ti < toks.length) {
          const r = checkToken(v, toks[ti], env, no, ti)
          if (!r.ok) return r
          seenArr(r.value)
          ti++
        }
        continue
      }
      let len
      try { len = evalExpr(spec.expr, env) } catch (e) { return fail(no, ti, e.message) }
      if (len < 0n) return fail(no, ti, `${tok.array}: negative length ${len}`)
      const n = Number(len)
      // 대괄호 배열: "[a,b,c]" 한 토큰, 길이 0 이면 "[]"
      if (spec.kind === 'bracket') {
        if (ti >= toks.length) return fail(no, ti, `expected ${tok.array}, line ended`)
        const m = /^\[(.*)\]$/.exec(toks[ti])
        if (!m) return fail(no, ti, `${tok.array}: "${toks[ti].slice(0, 40)}" is not a [a,b,...] list`)
        const items = m[1] === '' ? [] : m[1].split(',')
        if (items.length !== n) return fail(no, ti, `${tok.array}: expected ${n} values, got ${items.length}`)
        for (const raw of items) {
          const r = checkToken(v, raw, env, no, ti)
          if (!r.ok) return r
          seenArr(r.value)
        }
        ti++
        continue
      }
      // 문자 배열은 공백 없이 한 토큰으로 붙여 쓴 줄(격자 행)도 받는다.
      if (v && v.type === 'char' && toks.length - ti === 1 && item.line.length === 1 && [...toks[ti]].length === n && n !== 1) {
        for (const ch of toks[ti]) {
          const r = checkToken(v, ch, env, no, ti)
          if (!r.ok) return r
        }
        ti++
        continue
      }
      if (toks.length - ti < n) return fail(no, toks.length, `${tok.array}: expected ${n} values, got ${toks.length - ti}`)
      for (let k = 0; k < n; k++) {
        const r = checkToken(v, toks[ti], env, no, ti)
        if (!r.ok) return r
        if (typeof r.value === 'bigint' && (maxSeen[tok.array] === undefined || r.value > maxSeen[tok.array])) maxSeen[tok.array] = r.value
        ti++
      }
    }
    if (ti !== toks.length) return fail(no, ti, `expected ${ti} tokens, got ${toks.length}`)
    return { ok: true }
  }

  function readItems(items) {
    for (const it of items) {
      if (Array.isArray(it.line)) {
        const r = readLine(it)
        if (!r.ok) return r
      } else if (it.repeat != null) {
        let n
        try { n = evalExpr(it.repeat, env) } catch (e) { return fail(lines[li] ? lines[li].no : 0, 0, e.message) }
        if (n < 0n) return fail(lines[li] ? lines[li].no : 0, 0, `negative repeat count ${n}`)
        for (let k = 0n; k < n; k++) {
          const before = li
          const r = readItems(it.body || [])
          if (!r.ok) return r
          // 줄을 읽지 않은 반복은 남은 반복도 같은 결과이므로 그만둔다(반복 횟수가 커도 오래 돌지 않게)
          if (li === before) break
        }
      } else {
        return fail(0, 0, 'unknown input item')
      }
    }
    return { ok: true }
  }

  try {
    const { countVar, until, body } = splitMulti(ir)
    if (until) {
      // 끝 줄 방식: 테스트를 읽기 전에 다음 줄이 끝 줄인지 먼저 본다(끝 줄 값이 변수 범위 밖이어도 된다)
      const isEnd = (l) => l.toks.length === until.length && l.toks.every((t, i) => t === until[i])
      while (li < lines.length && !isEnd(lines[li])) {
        const before = li
        const r2 = readItems(body)
        if (!r2.ok) return r2
        if (li === before) return fail(lines[li].no, 0, 'a test case reads no line')
      }
      if (li >= lines.length) return fail(lines.length ? lines[lines.length - 1].no + 1 : 1, 0, `input ended before the end line "${until.join(' ')}"`)
      li++
    } else if (countVar) {
      const r = readLine({ line: [countVar] })
      if (!r.ok) return r
      for (let k = 0n; k < env[countVar]; k++) {
        const before = li
        const r2 = readItems(body)
        if (!r2.ok) return r2
        if (li === before) break
      }
    } else {
      const r = readItems(body)
      if (!r.ok) return r
    }
  } catch (e) {
    if (e instanceof IrError) return fail(lines[li] ? lines[li].no : 0, 0, e.message)
    throw e
  }
  if (li < lines.length) return fail(lines[li].no, 0, 'extra input after the last expected line')
  return { ok: true, values: env, maxSeen }
}

// 검사를 통과한 입력의 개수 변수가 모두 scale 로 줄인 상한 이하인지.
export function fitsScale(ir, text, scale) {
  const r = validate(ir, text)
  if (!r.ok) return false
  const vars = varTable(ir)
  for (const name of countVars(ir)) {
    const seen = r.maxSeen[name]
    if (seen === undefined) continue
    const v = vars.get(name)
    let lo, hi
    try { [lo, hi] = intBounds(v, numericEnv(ir)) } catch { continue }
    if (seen > scaledHi(lo, hi, scale)) return false
  }
  return true
}

// 상한이 다른 변수를 참조하면 그 변수의 최댓값으로 바꿔 계산하기 위한 환경.
function numericEnv(ir) {
  const env = {}
  for (const v of ir.vars || []) {
    if (v.type === 'int' && isNumericLiteral(v.max)) env[v.name] = evalExpr(v.max, {})
  }
  return env
}

// ---------- 생성기 ----------

// 그래프 구조에서 정점 수 변수 이름. u 의 상한이 변수면 그것, 반복 횟수가 X-1 이면 X,
// 아니면 반복 횟수 변수를 읽는 줄의 다른 변수.
function vertexVarFor(ir, rep) {
  const vars = varTable(ir)
  const first = rep.body[0].line[endpointIdx(rep.body[0].line, vars)[0]]
  const u = vars.get(first)
  if (u && typeof u.max === 'string' && /^[A-Za-z_]\w*$/.test(u.max.trim())) return u.max.trim()
  const ast = parseExpr(rep.repeat)
  if (ast.k === '-' && ast.a.k === 'id' && ast.b.k === 'num' && ast.b.v === 1n) return ast.a.v
  if (ast.k === 'id') {
    let found = null
    walkItems(ir.input, (it) => {
      if (found || !Array.isArray(it.line)) return
      const names = it.line.filter((t) => typeof t === 'string')
      if (names.includes(ast.v)) found = names.find((n) => n !== ast.v && vars.get(n) && vars.get(n).type === 'int') || null
    })
    return found
  }
  return null
}

// 간선 줄의 두 끝점 자리. 앞의 두 토큰이 변수면 그 둘, 아니면 줄에서 처음 나오는 int 변수 둘(색 글자 같은 머리 토큰을 건너뛴다)
function endpointIdx(line, vars) {
  if (typeof line[0] === 'string' && typeof line[1] === 'string' && !(vars.get(line[0]) && vars.get(line[0]).type !== 'int')) return [0, 1]
  const ints = []
  line.forEach((t, i) => { if (typeof t === 'string' && vars.get(t) && vars.get(t).type === 'int') ints.push(i) })
  return ints.length >= 2 ? [ints[0], ints[1]] : null
}

function edgeRepeat(ir) {
  const vars = varTable(ir)
  let rep = null
  walkItems(ir.input, (it) => {
    if (rep || it.repeat == null) return
    const b = it.body || []
    if (b.length === 1 && Array.isArray(b[0].line) && b[0].line.length >= 2 && endpointIdx(b[0].line, vars)) rep = it
  })
  return rep
}

function graphPlan(ir) {
  const kind = ir.structure && ir.structure.kind
  if (kind !== 'tree' && kind !== 'connected_graph' && kind !== 'dag') return null
  const rep = edgeRepeat(ir)
  if (!rep) return null
  const nVar = vertexVarFor(ir, rep)
  if (!nVar) return null
  const ast = parseExpr(rep.repeat)
  const mVar = ast.k === 'id' ? ast.v : null
  const line = rep.body[0].line
  const [uIdx, vIdx] = endpointIdx(line, varTable(ir))
  return { kind, rep, nVar, mVar, uIdx, vIdx, uVar: line[uIdx], vVar: line[vIdx] }
}

function shuffle(arr, rng) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = rng.int(0, i)
    const t = arr[i]; arr[i] = arr[j]; arr[j] = t
  }
  return arr
}

// fit.u(x), fit.v(x): 정점 번호 x(base 를 더한 값)가 간선 줄의 첫째, 둘째 변수 범위 안인지.
// 두 변수의 범위가 정점 번호 전체보다 좁으면(예: Y <= N - 1) 그 범위를 벗어나는 자리에 정점을 두지 않는다.
function makeEdges(plan, n, m, base, rng, shape, fit = { u: () => true, v: () => true }) {
  let label = Array.from({ length: n }, (_, i) => i)
  if (shape !== 'sorted') shuffle(label, rng)
  const canU = (i) => fit.u(label[i] + base)
  const canV = (i) => fit.v(label[i] + base)
  const edges = []
  const seen = new Set()
  const add = (a, b) => {
    const key = a < b ? a * n + b : b * n + a
    if (a === b || seen.has(key)) return false
    seen.add(key)
    edges.push([a, b])
    return true
  }
  if (plan.kind === 'dag') {
    // 둘째 변수가 될 수 없는 정점은 앞으로, 첫째 변수가 될 수 없는 정점은 뒤로 보낸다(같은 무리 안 순서는 유지)
    const front = label.filter((x) => !fit.v(x + base) && fit.u(x + base))
    const back = label.filter((x) => !fit.u(x + base) && fit.v(x + base))
    if (front.length || back.length) {
      const mid = label.filter((x) => fit.u(x + base) === fit.v(x + base))
      label = [...front, ...mid, ...back]
    }
    const ok = (i, j) => i < j && canU(i) && canV(j)
    let allowed = 0
    for (let j = 0, us = 0; j < n; j++) {
      if (canV(j)) allowed += us
      if (canU(j)) us++
    }
    if (m > allowed) throw new IrError('GEN_CONFLICT', `dag with ${n} vertices cannot have ${m} edges within the endpoint bounds`)
    if (shape === 'sorted') {
      for (let i = 0; i + 1 < n && edges.length < m; i++) if (ok(i, i + 1)) add(i, i + 1)
    }
    const enumerate = () => {
      const all = []
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (ok(i, j)) all.push([i, j])
      shuffle(all, rng)
      for (const [i, j] of all) { if (edges.length >= m) break; add(i, j) }
    }
    if (m > allowed / 2) enumerate()
    else {
      let misses = 0
      while (edges.length < m) {
        const i = rng.int(0, n - 1), j = rng.int(0, n - 1)
        const a = Math.min(i, j), b = Math.max(i, j)
        if (i !== j && ok(a, b)) add(a, b)
        else if (++misses > 50 * m + 1000) { enumerate(); break }
      }
    }
    const out = edges.map(([i, j]) => [label[i], label[j]])
    // dag 는 방향을 유지한다(앞 정점 -> 뒤 정점)
    return (shape === 'sorted' ? out : shuffle(out, rng)).map(([a, b]) => [a + base, b + base])
  }
  // tree, connected_graph: 무작위 신장 트리 + 남은 간선. 간선은 두 방향 중 끝점 범위에 맞는 쪽으로 쓴다
  const orientable = (a, b) => (canU(a) && canV(b)) || (canU(b) && canV(a))
  for (let i = 1; i < n; i++) {
    const first = shape === 'sorted' ? i - 1 : rng.int(0, i - 1)
    let parent = -1
    for (let k = 0; k < i && parent < 0; k++) {
      const p = (first + k) % i
      if (orientable(i, p)) parent = p
    }
    if (parent < 0) throw new IrError('GEN_CONFLICT', `vertex ${label[i] + base} cannot be an endpoint within the endpoint bounds`)
    add(i, parent)
  }
  if (plan.kind === 'connected_graph') {
    const maxM = (n * (n - 1)) / 2
    if (m < n - 1 || m > maxM) throw new IrError('GEN_CONFLICT', `connected graph with ${n} vertices cannot have ${m} edges`)
    const enumerate = () => {
      const all = []
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (orientable(i, j)) all.push([i, j])
      shuffle(all, rng)
      for (const [i, j] of all) { if (edges.length >= m) break; add(i, j) }
      if (edges.length < m) throw new IrError('GEN_CONFLICT', `connected graph with ${n} vertices cannot have ${m} edges within the endpoint bounds`)
    }
    if (m > maxM / 2) enumerate()
    else {
      let misses = 0
      while (edges.length < m) {
        const i = rng.int(0, n - 1), j = rng.int(0, n - 1)
        if (orientable(i, j)) add(i, j)
        else if (++misses > 50 * m + 1000) { enumerate(); break }
      }
    }
  }
  const out = edges.map(([a, b]) => {
    let flip = shape !== 'sorted' && rng.int(0, 1) === 1
    const [x, y] = flip ? [b, a] : [a, b]
    if (!(canU(x) && canV(y))) flip = !flip
    return flip ? [label[b], label[a]] : [label[a], label[b]]
  })
  return (shape === 'sorted' ? out : shuffle(out, rng)).map(([a, b]) => [a + base, b + base])
}

// 변수 범위와 structure 에 맞는 입력 문자열을 만든다.
// scale: 개수 변수의 상한을 min + (max - min) * scale 로 줄인다(값 변수는 줄이지 않는다).
// opts.shape: 'random' | 'sorted'(배열 정렬, 그래프는 일자형) | 'same'(값 변수마다 같은 값)
// opts.counts: 'random' | 'max'(개수 변수를 줄인 상한으로)
// opts.values: 'full'(기본) | 'scaled'(정수 값 변수의 상한도 같은 비율로 줄인다. 줄인 값도 원래 범위 안이다)
export function generate(ir, seed, scale = 1, opts = {}) {
  const shape = opts.shape || 'random'
  const countsAt = opts.counts || 'random'
  const maxBytes = opts.maxBytes || MAX_INPUT_BYTES
  const rng = createRng(seed)
  const vars = varTable(ir)
  const counts = countVars(ir)
  const kind = ir.structure && ir.structure.kind
  const plan = graphPlan(ir)
  const sameVal = new Map()
  const env = {}
  const parts = []
  let bytes = 0

  const emit = (s) => {
    bytes += s.length + 1
    if (bytes > maxBytes) throw new IrError('INPUT_TOO_LARGE', `generated input exceeds ${maxBytes} bytes`)
    parts.push(s)
  }

  function countValue(v) {
    let [lo, fullHi] = intBounds(v, env)
    let hi = scaledHi(lo, fullHi, scale)
    if (plan && plan.mVar === v.name && env[plan.nVar] !== undefined) {
      const n = env[plan.nVar]
      const cap = (n * (n - 1n)) / 2n
      if (plan.kind === 'connected_graph' && lo < n - 1n) lo = n - 1n
      if (hi > cap) hi = cap
      // 줄인 상한이 n-1 보다 작아도 원래 상한이 허용하면 연결에 필요한 n-1 까지 올린다
      if (plan.kind === 'connected_graph' && hi < lo && lo <= fullHi && lo <= cap) hi = lo
    }
    if (hi < lo) throw new IrError('GEN_CONFLICT', `${v.name}: empty range [${lo}, ${hi}]`)
    return countsAt === 'max' ? hi : rng.big(lo, hi)
  }

  function valueOf(name) {
    const v = vars.get(name)
    if (!v) throw new IrError('UNKNOWN_VAR', `unknown variable ${name}`)
    if (v.type === 'int' && counts.has(name)) return countValue(v)
    if (shape === 'same' && sameVal.has(name)) return sameVal.get(name)
    let out
    if (v.type === 'int') {
      const [lo, fullHi] = intBounds(v, env)
      const hi = opts.values === 'scaled' ? minBig(scaledHi(lo, fullHi, scale), lo + VALUE_SPAN_CAP) : fullHi
      const r = rng.u32() % 20
      out = r === 0 ? lo : r === 1 ? hi : rng.big(lo, hi)
    } else if (v.type === 'real') {
      const lo = v.min == null ? 0 : realBound(v.min, env)
      const hi = v.max == null ? lo : realBound(v.max, env)
      out = Number((lo + (hi - lo) * rng.real()).toFixed(3))
    } else if (v.type === 'char') {
      const cs = parseCharset(v.charset)
      out = cs[rng.int(0, cs.length - 1)]
    } else if (v.type === 'string') {
      let [lo, hi] = intBounds(v, env)
      hi = scaledHi(lo, hi, scale)
      const len = Number(countsAt === 'max' ? hi : rng.big(lo, hi))
      const cs = parseCharset(v.charset)
      if (bytes + len > maxBytes) throw new IrError('INPUT_TOO_LARGE', `generated input exceeds ${maxBytes} bytes`)
      if (shape === 'same') out = cs[0].repeat(len)
      else {
        const a = new Array(len)
        for (let i = 0; i < len; i++) a[i] = cs[rng.int(0, cs.length - 1)]
        if (shape === 'sorted') a.sort()
        out = a.join('')
      }
      // 공백이 있는 charset 은 줄 전체를 읽으므로 앞뒤 공백을 공백이 아닌 글자로 바꾼다
      const solid = cs.filter((c) => c !== ' ')
      if (cs.includes(' ') && solid.length && out.length && (out[0] === ' ' || out[out.length - 1] === ' ')) {
        const a = [...out]
        if (a[0] === ' ') a[0] = solid[rng.int(0, solid.length - 1)]
        if (a[a.length - 1] === ' ') a[a.length - 1] = solid[rng.int(0, solid.length - 1)]
        out = a.join('')
      }
    } else {
      throw new IrError('BAD_TYPE', `${name}: unknown type ${v.type}`)
    }
    if (shape === 'same') sameVal.set(name, out)
    return out
  }

  // alone: 그 줄의 유일한 토큰이다(줄 나머지 배열은 빈 줄이 되지 않게 1개 이상 만든다)
  function arrayOf(tok, alone = false) {
    const v = vars.get(tok.array)
    if (!v) throw new IrError('UNKNOWN_VAR', `unknown variable ${tok.array}`)
    const spec = parseArrayLen(tok.len)
    const marker = spec.marker
    let n
    if (spec.kind === 'rest') {
      const cap = evalExpr(spec.expr, env)
      const lo = alone ? 1n : 0n
      if (cap < lo) throw new IrError('GEN_CONFLICT', `${tok.array}: rest(${cap}) cannot fill the line`)
      const hi = scaledHi(lo, cap, scale)
      n = Number(countsAt === 'max' ? hi : rng.big(lo, hi))
    } else if (spec.kind === 'until') {
      // 끝 표시 배열의 길이는 개수 변수처럼 최대 개수를 scale 로 줄인 범위에서 고른다
      const cap = evalExpr(spec.expr, env)
      if (cap < 0n) throw new IrError('GEN_CONFLICT', `${tok.array}: negative length`)
      const hi = scaledHi(0n, cap, scale)
      n = Number(countsAt === 'max' ? hi : rng.big(0n, hi))
    } else {
      n = Number(evalExpr(spec.expr, env))
    }
    if (n < 0) throw new IrError('GEN_CONFLICT', `${tok.array}: negative length`)
    if (n * 2 + bytes > maxBytes) throw new IrError('INPUT_TOO_LARGE', `generated input exceeds ${maxBytes} bytes`)
    let a
    if (v.type === 'int' && (kind === 'permutation' || kind === 'distinct')) {
      const [lo, hi] = intBounds(v, env)
      if (hi - lo + 1n < BigInt(n)) throw new IrError('GEN_CONFLICT', `${tok.array}: range too small for ${n} distinct values`)
      if (kind === 'permutation' || hi - lo + 1n <= BigInt(n) * 2n) {
        const pool = Array.from({ length: Number(hi - lo + 1n) }, (_, i) => lo + BigInt(i))
        a = shuffle(pool, rng).slice(0, n)
      } else {
        const s = new Set()
        a = []
        while (a.length < n) { const x = rng.big(lo, hi); if (!s.has(x)) { s.add(x); a.push(x) } }
      }
      if (shape === 'sorted') a.sort((x, y) => (x < y ? -1 : x > y ? 1 : 0))
    } else {
      a = new Array(n)
      for (let i = 0; i < n; i++) a[i] = valueOf(tok.array)
      if (kind === 'sorted' || shape === 'sorted') {
        a.sort((x, y) => (x < y ? -1 : x > y ? 1 : 0))
      }
    }
    if (marker != null) {
      // 원소가 끝 표시와 같으면 다시 뽑는다
      for (let i = 0; i < a.length; i++) {
        for (let tries = 0; String(a[i]) === marker; tries++) {
          if (tries >= 20) throw new IrError('GEN_CONFLICT', `${tok.array}: values keep equal the marker ${marker}`)
          a[i] = valueOf(tok.array)
        }
      }
      return a.length ? `${a.map(String).join(' ')} ${marker}` : marker
    }
    if (spec.kind === 'bracket') return `[${a.map(String).join(',')}]`
    return a.map(String).join(' ')
  }

  // 간선 끝점 변수의 범위 검사 함수. 범위를 지금 계산할 수 없으면(같은 줄 변수 참조 등) 검사하지 않는다
  function endpointFit(name) {
    const v = vars.get(name)
    let lo, hi
    try { [lo, hi] = intBounds(v, env) } catch { return () => true }
    return (x) => BigInt(x) >= lo && BigInt(x) <= hi
  }

  function genLine(item, edge) {
    const out = []
    item.line.forEach((tok, idx) => {
      if (typeof tok === 'string') {
        let val
        if (edge && idx === plan.uIdx) val = BigInt(edge[0])
        else if (edge && idx === plan.vIdx) val = BigInt(edge[1])
        else val = valueOf(tok)
        env[tok] = val
        out.push(String(val))
      } else {
        out.push(arrayOf(tok, item.line.length === 1))
      }
    })
    emit(out.join(' '))
  }

  function genItems(items) {
    for (const it of items) {
      if (Array.isArray(it.line)) {
        genLine(it, null)
      } else if (it.repeat != null) {
        const n = evalExpr(it.repeat, env)
        if (n < 0n) throw new IrError('GEN_CONFLICT', `negative repeat count ${n}`)
        const nv = plan && it === plan.rep ? Number(env[plan.nVar]) : NaN
        if (plan && it === plan.rep && Number.isFinite(nv) && (plan.kind !== 'tree' || Number(n) === nv - 1)) {
          const base = Number(intBounds(vars.get(plan.uVar), env)[0])
          const edges = makeEdges(plan, nv, Number(n), base, rng, shape, { u: endpointFit(plan.uVar), v: endpointFit(plan.vVar) })
          for (const e of edges) genLine(it.body[0], e)
        } else {
          for (let k = 0n; k < n; k++) genItems(it.body || [])
        }
      }
    }
  }

  const { countVar, until, body } = splitMulti(ir)
  if (until) {
    // 끝 줄 방식: 테스트 1~UNTIL_TESTS_MAX 개 뒤에 끝 줄. 첫 줄이 끝 줄과 같은 테스트는 다시 만든다
    const endLine = until.join(' ')
    const t = countsAt === 'max' ? UNTIL_TESTS_MAX : rng.int(1, UNTIL_TESTS_MAX)
    for (let k = 0; k < t; k++) {
      for (let tries = 0; ; tries++) {
        const at = parts.length
        const atBytes = bytes
        genItems(body)
        if (parts[at] !== endLine) break
        parts.length = at
        bytes = atBytes
        if (tries >= 20) throw new IrError('GEN_CONFLICT', `test cases keep starting with the end line ${endLine}`)
      }
    }
    emit(endLine)
  } else if (countVar) {
    const t = countValue(vars.get(countVar))
    env[countVar] = t
    emit(String(t))
    for (let k = 0n; k < t; k++) genItems(body)
  } else {
    genItems(body)
  }
  return parts.join('\n') + '\n'
}

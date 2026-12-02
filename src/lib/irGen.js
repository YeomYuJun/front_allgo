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

// 다른 변수의 반복 횟수, 배열 길이, 문자열 길이로 쓰이는 변수(개수 변수) 이름 집합.
export function countVars(ir) {
  const acc = new Set()
  const vars = varTable(ir)
  walkItems(ir.input, (it) => {
    if (it.repeat != null) exprVars(it.repeat, acc)
    for (const tok of it.line || []) if (tok && typeof tok === 'object' && tok.len != null) exprVars(tok.len, acc)
  })
  for (const v of vars.values()) {
    if (v.type === 'string') {
      for (const b of [v.min, v.max]) if (typeof b === 'string' && !isNumericLiteral(b)) exprVars(b, acc)
    }
  }
  if (ir.multiTest && ir.multiTest.countVar) acc.add(ir.multiTest.countVar)
  // 그래프 구조의 정점 수 변수는 간선 끝점의 상한으로만 쓰여도 개수 변수로 넣어 간선 수와 함께 줄인다.
  const plan = graphPlan(ir)
  if (plan) acc.add(plan.nVar)
  for (const name of [...acc]) if (!vars.has(name)) acc.delete(name)
  return acc
}

// multiTest 가 있으면 [countVar 줄, 테스트 하나의 항목들] 로 나눈다. input 이 countVar 줄로 시작하면 그 줄을 뺀다.
function splitMulti(ir) {
  const items = ir.input || []
  const mt = ir.multiTest && ir.multiTest.countVar
  if (!mt) return { countVar: null, body: items }
  const first = items[0]
  if (first && Array.isArray(first.line) && first.line.length === 1 && first.line[0] === mt) {
    return { countVar: mt, body: items.slice(1) }
  }
  return { countVar: mt, body: items }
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
    if (l.trim() !== '') lines.push({ no: i + 1, toks: l.trim().split(/\s+/) })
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
    const { no, toks } = lines[li++]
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
      let len
      try { len = evalExpr(tok.len, env) } catch (e) { return fail(no, ti, e.message) }
      if (len < 0n) return fail(no, ti, `${tok.array}: negative length ${len}`)
      const n = Number(len)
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
          const r = readItems(it.body || [])
          if (!r.ok) return r
        }
      } else {
        return fail(0, 0, 'unknown input item')
      }
    }
    return { ok: true }
  }

  try {
    const { countVar, body } = splitMulti(ir)
    if (countVar) {
      const r = readLine({ line: [countVar] })
      if (!r.ok) return r
      for (let k = 0n; k < env[countVar]; k++) {
        const r2 = readItems(body)
        if (!r2.ok) return r2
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
  const first = rep.body[0].line[0]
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

function edgeRepeat(ir) {
  let rep = null
  walkItems(ir.input, (it) => {
    if (rep || it.repeat == null) return
    const b = it.body || []
    if (b.length === 1 && Array.isArray(b[0].line) && b[0].line.length >= 2 &&
      typeof b[0].line[0] === 'string' && typeof b[0].line[1] === 'string') rep = it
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
  return { kind, rep, nVar, mVar, uVar: rep.body[0].line[0], vVar: rep.body[0].line[1] }
}

function shuffle(arr, rng) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = rng.int(0, i)
    const t = arr[i]; arr[i] = arr[j]; arr[j] = t
  }
  return arr
}

function makeEdges(plan, n, m, base, rng, shape) {
  const label = Array.from({ length: n }, (_, i) => i)
  if (shape !== 'sorted') shuffle(label, rng)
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
    const maxM = (n * (n - 1)) / 2
    if (m > maxM) throw new IrError('GEN_CONFLICT', `dag with ${n} vertices cannot have ${m} edges`)
    if (shape === 'sorted') {
      for (let i = 0; i + 1 < n && edges.length < m; i++) add(i, i + 1)
    }
    if (m > maxM / 2) {
      const all = []
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) all.push([i, j])
      shuffle(all, rng)
      for (const [i, j] of all) { if (edges.length >= m) break; add(i, j) }
    } else {
      while (edges.length < m) { const i = rng.int(0, n - 1), j = rng.int(0, n - 1); if (i !== j) add(Math.min(i, j), Math.max(i, j)) }
    }
    const out = edges.map(([i, j]) => [label[i], label[j]])
    // dag 는 방향을 유지한다(앞 정점 -> 뒤 정점)
    return (shape === 'sorted' ? out : shuffle(out, rng)).map(([a, b]) => [a + base, b + base])
  }
  // tree, connected_graph: 무작위 신장 트리 + 남은 간선
  for (let i = 1; i < n; i++) add(i, shape === 'sorted' ? i - 1 : rng.int(0, i - 1))
  if (plan.kind === 'connected_graph') {
    const maxM = (n * (n - 1)) / 2
    if (m < n - 1 || m > maxM) throw new IrError('GEN_CONFLICT', `connected graph with ${n} vertices cannot have ${m} edges`)
    if (m > maxM / 2) {
      const all = []
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) all.push([i, j])
      shuffle(all, rng)
      for (const [i, j] of all) { if (edges.length >= m) break; add(i, j) }
    } else {
      while (edges.length < m) add(rng.int(0, n - 1), rng.int(0, n - 1))
    }
  }
  const out = edges.map(([a, b]) => (shape !== 'sorted' && rng.int(0, 1) ? [label[b], label[a]] : [label[a], label[b]]))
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
    } else {
      throw new IrError('BAD_TYPE', `${name}: unknown type ${v.type}`)
    }
    if (shape === 'same') sameVal.set(name, out)
    return out
  }

  function arrayOf(tok) {
    const v = vars.get(tok.array)
    if (!v) throw new IrError('UNKNOWN_VAR', `unknown variable ${tok.array}`)
    const n = Number(evalExpr(tok.len, env))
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
    return a.map(String).join(' ')
  }

  function genLine(item, edge) {
    const out = []
    item.line.forEach((tok, idx) => {
      if (typeof tok === 'string') {
        let val
        if (edge && idx < 2) val = BigInt(edge[idx])
        else val = valueOf(tok)
        env[tok] = val
        out.push(String(val))
      } else {
        out.push(arrayOf(tok))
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
          const edges = makeEdges(plan, nv, Number(n), base, rng, shape)
          for (const e of edges) genLine(it.body[0], e)
        } else {
          for (let k = 0n; k < n; k++) genItems(it.body || [])
        }
      }
    }
  }

  const { countVar, body } = splitMulti(ir)
  if (countVar) {
    const t = countValue(vars.get(countVar))
    env[countVar] = t
    emit(String(t))
    for (let k = 0n; k < t; k++) genItems(body)
  } else {
    genItems(body)
  }
  return parts.join('\n') + '\n'
}

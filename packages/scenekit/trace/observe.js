// 관측값: 풀이를 예제로 실행한 끝에 최상위 변수의 모양을 잰다(계획 요청의 preVerdict.observed).
// Worker 안에서 observe prelude 로 돈다. import 하지 않고 DOM 을 참조하지 않는다.

export const OBSERVE_LIMITS = { samples: 5, vars: 30, name: 40, fillString: 40 }

function isTyped(v) { return ArrayBuffer.isView(v) && !(v instanceof DataView) }

/* JSON 으로 그대로 옮길 수 있는 원시값이면 그 값, 아니면 undefined */
function jsonPrimitive(v) {
  if (v === null || v === undefined) return null
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined
  if (typeof v === 'boolean') return v
  if (typeof v === 'string') return v.length <= OBSERVE_LIMITS.fillString ? v : undefined
  return undefined
}

/* 원소의 절반 넘게 나온 원시값. 없으면 undefined. each(f) 는 원소마다 f 를 부른다 */
function majority(each, n) {
  if (!n) return undefined
  let cand, count = 0
  each((v) => {
    if (count === 0) { cand = v; count = 1 } else if (Object.is(cand, v) || cand === v) count++
    else count--
  })
  let hits = 0
  each((v) => { if (Object.is(cand, v) || cand === v) hits++ })
  if (hits * 2 <= n) return undefined
  return jsonPrimitive(cand)
}

function withFill(out, each, n) {
  const fill = majority(each, n)
  if (fill !== undefined) out.fill = fill
  return out
}

/* 값 하나의 모양: { kind, length?, rows?, cols?, fill? } */
export function shapeOfValue(v) {
  if (v === null || v === undefined) return { kind: 'other' }
  const t = typeof v
  if (t === 'number') return { kind: 'number' }
  if (t === 'bigint') return { kind: 'bigint' }
  if (t === 'boolean') return { kind: 'boolean' }
  if (t === 'string') return { kind: 'string', length: v.length }
  if (isTyped(v)) return withFill({ kind: 'typed', length: v.length }, (f) => { for (let i = 0; i < v.length; i++) f(v[i]) }, v.length)
  if (Array.isArray(v)) {
    if (v.length && v.every((r) => Array.isArray(r) || isTyped(r))) {
      const cols = v[0].length
      if (v.every((r) => r.length === cols)) {
        const each = (f) => { for (const r of v) for (let i = 0; i < r.length; i++) f(r[i]) }
        return withFill({ kind: 'array2d', rows: v.length, cols }, each, v.length * cols)
      }
    }
    return withFill({ kind: 'array', length: v.length }, (f) => { for (let i = 0; i < v.length; i++) f(v[i]) }, v.length)
  }
  if (v instanceof Map) return { kind: 'map', length: v.size }
  if (v instanceof Set) return { kind: 'set', length: v.size }
  if (t === 'object') return { kind: 'object' }
  return { kind: 'other' }
}

/* pairs: [[이름, () => 값]]. 반환: { 이름: 모양 }. 초기화 전이거나 함수인 변수는 뺀다 */
export function measureVars(pairs) {
  const vars = {}
  let n = 0
  for (const [name, get] of pairs) {
    if (n >= OBSERVE_LIMITS.vars) break
    if (typeof name !== 'string' || name.length > OBSERVE_LIMITS.name) continue
    let v
    try { v = get() } catch { continue }
    if (typeof v === 'function') continue
    vars[name] = shapeOfValue(v)
    n++
  }
  return vars
}

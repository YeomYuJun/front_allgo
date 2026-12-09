// 구성 요소 등록부. components/*.js 를 모두 모은다. 구성 요소를 더할 때 이 파일은 고치지 않는다.
// 구성 요소에 넘기는 도우미 두 가지도 둔다: 값 저장소에서 경로를 읽는 read, 노드 key 를 만드는 env.

const modules = import.meta.glob('./components/*.js', { eager: true })

export const COMPONENTS = new Map(
  Object.values(modules).map((m) => m.default).filter((c) => c && c.name).map((c) => [c.name, c]),
)

export function getComponent(name) { return COMPONENTS.get(name) || null }

export function componentNames() { return [...COMPONENTS.keys()].sort() }

/* 기존 뷰 유형에 대응하는 구성 요소. 없으면 null */
export function byLegacyType(type) {
  for (const c of COMPONENTS.values()) if (c.legacyType === type) return c
  return null
}

export const PATH_RE = /^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*|\[\d+\])*$/

/* 경로를 토막으로. 형식이 틀리면 null. 예: 'a.b[2]' -> ['a', '.b', 2] */
export function parsePath(path) {
  if (typeof path !== 'string' || !PATH_RE.test(path)) return null
  const head = path.match(/^[A-Za-z_][A-Za-z0-9_]*/)[0]
  const parts = [head]
  const re = /\.([A-Za-z_][A-Za-z0-9_]*)|\[(\d+)\]/g
  re.lastIndex = head.length
  let m
  while ((m = re.exec(path))) parts.push(m[1] !== undefined ? `.${m[1]}` : Number(m[2]))
  return parts
}

function kindOf(v) {
  if (Array.isArray(v)) {
    if (v.length && v.every((x) => Array.isArray(x) && x.length && x.every((y) => Array.isArray(y)))) return 'cube'
    if (v.length && v.every((x) => Array.isArray(x))) return 'table'
    if (v.length && v.every((x) => x && typeof x === 'object' && !Array.isArray(x))) return 'records'
    return 'list'
  }
  if (v && typeof v === 'object') return 'record'
  return 'scalar'
}

function dictGet(pairs, key) {
  const hit = pairs.find((p) => p[0] === key || String(p[0]) === String(key))
  return hit ? hit[1] : undefined
}

/*
 * values: Map<이름, { kind, value }> (replay 의 값 저장소).
 * 반환하는 read(path) 는 { kind, value } 또는 undefined. 첫 토막 뒤의 값은 모양으로 kind 를 다시 정한다.
 */
export function makeReader(values) {
  return function read(path) {
    const parts = parsePath(path)
    if (!parts) return undefined
    const root = values.get(parts[0])
    if (!root) return undefined
    if (parts.length === 1) return root
    let kind = root.kind, v = root.value
    for (let i = 1; i < parts.length; i++) {
      const p = parts[i]
      if (kind === 'dict') v = dictGet(v, typeof p === 'number' ? p : p.slice(1))
      else if (typeof p === 'number') v = Array.isArray(v) ? v[p] : undefined
      else v = v && typeof v === 'object' && !Array.isArray(v) ? v[p.slice(1)] : undefined
      if (v === undefined) return undefined
      kind = kindOf(v)
    }
    return { kind, value: v }
  }
}

/* build 에 넘기는 환경. key(role, idx) 는 '<줄 번호>:<역할>:<색인>' */
export function makeEnv(line, extra = {}) {
  return { ...extra, line, key: (role, idx) => `${line}:${role}:${idx}` }
}

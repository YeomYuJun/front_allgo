// 예측 질문: 주 구성 요소의 칸이 정확히 하나 바뀌는 프레임을 고르고, 사용자가 고른 칸을 실제 변화와 대조한다.
// 장면은 키트 렌더러의 sceneAt(k) 가 돌려주는 노드 배열이다. 칸은 src 가 있는 rect, circle 노드다.

const CELL_KINDS = new Set(['rect', 'circle'])

/* 노드 key '<줄>:<역할>:<색인>' 의 줄 번호. 형식이 다르면 null */
export function lineOfKey(key) {
  const m = typeof key === 'string' ? key.match(/^(\d+):/) : null
  return m ? Number(m[1]) : null
}

/* 값에서 나온 칸 노드(src 가 있는 rect, circle). line 을 주면 그 줄만 */
export function cellsOf(nodes, line = null) {
  return (Array.isArray(nodes) ? nodes : []).filter((n) => n && n.src && !n.ghost && CELL_KINDS.has(n.kind)
    && (line === null || lineOfKey(n.key) === line))
}

/* 주 구성 요소의 줄: 칸 노드가 있는 줄 중 번호가 가장 작은 줄(구성 줄 순서의 첫 줄, 기본 구성이면 main 열의 첫 뷰) */
export function mainLine(nodes) {
  let best = null
  for (const n of cellsOf(nodes)) {
    const l = lineOfKey(n.key)
    if (l !== null && (best === null || l < best)) best = l
  }
  return best
}

/*
 * 프레임 k 에서 바뀐 칸. 두 장면에 모두 있는 칸 중 글자가 달라진 것과, 한쪽에만 있는 칸의 수를 센다.
 * 같은 값을 두 번 그리는 구성 요소(heap 의 배열 칸과 트리 노드)는 출처가 같으므로 한 칸으로 센다.
 * 반환: { changed: [{ key, src, before, after }], added, removed }
 */
export function diffCells(prev, cur, line) {
  const a = new Map(cellsOf(prev, line).map((n) => [n.key, n]))
  const b = new Map(cellsOf(cur, line).map((n) => [n.key, n]))
  const changed = []
  let added = 0, removed = 0
  for (const [k, n] of b) {
    const o = a.get(k)
    if (!o) { added++; continue }
    if ((o.text ?? '') === (n.text ?? '')) continue
    if (changed.some((c) => sameSrc(c.src, n.src))) continue
    changed.push({ key: k, src: n.src, before: o.text ?? '', after: n.text ?? '' })
  }
  for (const k of a.keys()) if (!b.has(k)) removed++
  return { changed, added, removed }
}

/*
 * 후보 프레임. sceneAt(k) 는 프레임 k개를 적용한 장면, total 은 프레임 수.
 * 주 줄의 칸 수가 그대로이고 글자가 바뀐 칸이 정확히 하나인 프레임 k(1..total)를 고른다.
 * 반환: [{ k, key, src, before, after }]. 많은 기록에서 너무 오래 걸리지 않게 maxScan 프레임까지만 본다
 */
export function findCandidates(sceneAt, total, { maxScan = 3000 } = {}) {
  const last = Math.min(total, maxScan)
  if (last < 1) return []
  const line = mainLine(sceneAt(last))
  if (line === null) return []
  const out = []
  let prev = sceneAt(0)
  for (let k = 1; k <= last; k++) {
    const cur = sceneAt(k)
    const d = diffCells(prev, cur, line)
    if (d.changed.length === 1 && !d.added && !d.removed) out.push({ k, ...d.changed[0] })
    prev = cur
  }
  return out
}

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
const nameOf = (s) => (s && typeof s.name === 'string' ? `n:${s.name}` : s && typeof s.view === 'string' ? `v:${s.view}` : null)

/* 두 출처가 같은 칸인지. 이름(또는 뷰 id)과 색인이 모두 같아야 한다 */
export function sameSrc(a, b) {
  return nameOf(a) !== null && nameOf(a) === nameOf(b) && same(a.at, b.at)
}

/* 사용자가 고른 칸(hit 의 src)이 정답 칸과 같은지 */
export function isAnswer(picked, answer) {
  return !!picked && !!answer && sameSrc(picked, answer)
}

/* head 뒤의 첫 후보. 없으면 처음 후보로 돌아간다 */
export function nextCandidate(cands, head) {
  if (!cands.length) return null
  return cands.find((c) => c.k > head) || cands[0]
}

/* 출처 문구: 이름이면 name[색인], 뷰면 뷰 (색인) */
export function srcLabel(src) {
  if (!src) return ''
  const has = src.at !== null && src.at !== undefined
  const idx = Array.isArray(src.at) ? src.at.join(', ') : src.at
  if (typeof src.name === 'string') return `${src.name}${has ? `[${idx}]` : ''}`
  return `${src.view || ''}${has ? ` (${idx})` : ''}`
}

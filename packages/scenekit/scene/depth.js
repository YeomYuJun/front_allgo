// 깊이 계산: 장면 노드를 판(줄, sheet)별로 나누고, tag 와 이번 프레임 변화에 따라 노드를 조금 떠오르게 한다.
// 장면 노드만 보고 정하므로 구성 요소와 기록 방식에 상관없다.

// tag 별로 더 떠오르는 높이(px)와 이번 프레임에 값이 바뀐 노드가 더 떠오르는 높이
export const TAG_LIFT = { active: 9, compare: 6, path: 5, candidate: 4 }
export const RECENT_LIFT = 4

/* 노드 key '<줄>:<역할>:<색인>' 의 줄 번호. 형식이 다르면 0 */
export function lineOfKey(key) {
  const n = parseInt(key, 10)
  return Number.isInteger(n) ? n : 0
}

/* 노드가 가진 가장 큰 높이. 선은 양 끝, path 는 점들 중 큰 값, box 는 윗면 */
export function liftOf(n) {
  if (n.kind === 'line' || n.kind === 'arrow') return Math.max(n.lift1 ?? n.lift ?? 0, n.lift2 ?? n.lift ?? 0)
  if (n.kind === 'path' && Array.isArray(n.lifts)) return Math.max(0, ...n.lifts)
  if (n.kind === 'box') return (n.lift || 0) + (n.d || 0)
  return n.lift || 0
}

function boxOf(n) {
  if (n.kind === 'rect') return { x0: n.x, y0: n.y, x1: n.x + n.w, y1: n.y + n.h }
  if (n.kind === 'circle') return { x0: n.cx - n.r, y0: n.cy - n.r, x1: n.cx + n.r, y1: n.cy + n.r }
  return null
}

const inside = (b, x, y) => x >= b.x0 - 1 && x <= b.x1 + 1 && y >= b.y0 - 1 && y <= b.y1 + 1

/*
 * tag 가 있거나 이번 프레임에 바뀐(recent) 칸과 원을 TAG_LIFT, RECENT_LIFT 만큼 더 떠오르게 한 새 노드 배열.
 * 같은 줄, 같은 sheet 에서 그 도형 위에 놓인 노드(글자, 테두리, 끝점이 도형 안인 선, 범위 가운데가 도형 안인 path)도 같은 만큼 올려 도형에 가려지지 않게 한다.
 * ghost 노드와 불투명도가 0.5 미만인 띠는 올리지 않는다.
 */
export function emphasisLift(nodes) {
  const raised = []
  for (const n of nodes) {
    if (n.ghost || (n.kind !== 'rect' && n.kind !== 'circle')) continue
    const add = (TAG_LIFT[n.tag] || 0) + (n.recent ? RECENT_LIFT : 0)
    // 넓은 띠(행·열 강조)는 칸이 아니므로 뺀다
    if (!add || (n.opacity ?? 1) < 0.5) continue
    raised.push({ node: n, line: lineOfKey(n.key), sheet: n.sheet, add, box: boxOf(n) })
  }
  if (!raised.length) return nodes
  const own = new Map(raised.map((r) => [r.node, r.add]))
  const addAt = (n, x, y) => {
    const line = lineOfKey(n.key)
    let best = 0
    for (const r of raised) {
      if (r.line !== line || r.sheet !== n.sheet || r.node === n) continue
      if (inside(r.box, x, y) && r.add > best) best = r.add
    }
    return best
  }
  return nodes.map((n) => {
    if (n.ghost) return n
    if (own.has(n)) return { ...n, lift: (n.lift || 0) + own.get(n) }
    if (n.kind === 'line' || n.kind === 'arrow') {
      const a = addAt(n, n.x1, n.y1), b = addAt(n, n.x2, n.y2)
      if (!a && !b) return n
      return { ...n, lift1: (n.lift1 ?? n.lift ?? 0) + a, lift2: (n.lift2 ?? n.lift ?? 0) + b }
    }
    if (n.kind === 'path') {
      // 범위의 가운데가 떠오른 도형 안인 path(도형 둘레의 고리 등)는 그 도형과 함께 모든 점을 같은 만큼 올린다
      const xs = n.points.map((p) => p[0]), ys = n.points.map((p) => p[1])
      const whole = addAt(n, (Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2)
      if (whole) return { ...n, lifts: n.points.map((_, i) => ((n.lifts && n.lifts[i]) || 0) + whole + 0.5) }
      const adds = n.points.map(([x, y]) => addAt(n, x, y))
      if (!adds.some(Boolean)) return n
      return { ...n, lifts: n.points.map((_, i) => ((n.lifts && n.lifts[i]) || 0) + adds[i]) }
    }
    const [x, y] = n.kind === 'rect' ? [n.x + n.w / 2, n.y + n.h / 2] : n.kind === 'circle' ? [n.cx, n.cy] : [n.x, n.y]
    // 넓은 띠는 칸 위의 장식이 아니다
    if (n.kind === 'rect' && (n.opacity ?? 1) < 0.5) return n
    const a = addAt(n, x, y)
    return a ? { ...n, lift: (n.lift || 0) + a + 0.5 } : n
  })
}

/*
 * 노드를 판별로 나눈다. 판의 id 는 '<줄>' 또는 '<줄>/<sheet>' 다.
 * 반환: Map<id, { line, sheet(없으면 null), focus(그 줄에서 ghost 가 아닌 sheet 인지), face('up' 이면 바닥에 눕는 판), nodes }>
 */
export function splitPlates(nodes) {
  const plates = new Map()
  for (const n of nodes) {
    const line = lineOfKey(n.key)
    const sheet = Number.isInteger(n.sheet) ? n.sheet : null
    const id = sheet === null ? String(line) : `${line}/${sheet}`
    let p = plates.get(id)
    if (!p) { p = { line, sheet, focus: false, face: null, nodes: [] }; plates.set(id, p) }
    if (n.face) p.face = n.face
    if (!n.ghost) p.focus = true
    p.nodes.push(n)
  }
  return plates
}

/* 장면에 깊이가 있는지: sheet 가 있거나 liftMin 보다 높이 떠오른 노드가 있으면 true */
/*
 * 깊이가 값의 공간 축인지: 세 축 표의 층(sheet), 세 번째 좌표가 있는 그래프의 공과 카메라를 향하는 글자(billboard),
 * 평면 구성 요소의 z 축. 칸 값을 막대 높이로 띄운 것(배열, 격자, 트리의 높이)은 칸의 글자와 같은 값이라 공간 축이 아니다
 */
export function hasSpace(nodes) {
  return nodes.some((n) => Number.isInteger(n.sheet) || n.billboard === true || n.kind === 'ball' || (typeof n.key === 'string' && n.key.endsWith(':axis:z')))
}

export function hasDepth(nodes, liftMin = 12) {
  return nodes.some((n) => Number.isInteger(n.sheet) || liftOf(n) > liftMin)
}

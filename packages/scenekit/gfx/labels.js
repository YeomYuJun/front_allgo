// 화면 공간 글자의 계산: 3차원 기준점의 화면 투영, 화면에서의 길이, 표시 수준, 겹치는 글자 빼기.
// three 와 DOM 에 기대지 않는 순수 함수만 둔다. 행렬은 열 우선 16개 수(three 의 Matrix4.elements)다.

/*
 * 세계 좌표 p([x, y, z])를 화면 좌표로 투영한다. m 은 투영 행렬 x 시점 행렬.
 * 반환 { x, y, depth, inside }: x, y 는 화면 px(왼쪽 위 원점), depth 는 정규화 깊이(-1..1, 작을수록 가깝다).
 * inside 는 카메라 앞에 있고 화면 안에 들어오는지
 */
export function project(p, m, W, H) {
  const [x, y, z] = p
  const cx = m[0] * x + m[4] * y + m[8] * z + m[12]
  const cy = m[1] * x + m[5] * y + m[9] * z + m[13]
  const cz = m[2] * x + m[6] * y + m[10] * z + m[14]
  const cw = m[3] * x + m[7] * y + m[11] * z + m[15]
  if (cw <= 1e-9) return { x: NaN, y: NaN, depth: Infinity, inside: false }
  const nx = cx / cw, ny = cy / cw, nz = cz / cw
  const sx = ((nx + 1) / 2) * W, sy = ((1 - ny) / 2) * H
  return { x: sx, y: sy, depth: nz, inside: nz >= -1 && nz <= 1 && sx >= 0 && sx <= W && sy >= 0 && sy <= H }
}

/* 두 세계 좌표 a, b 가 화면에서 떨어진 거리(px). 하나라도 카메라 뒤면 0 */
export function screenLength(a, b, m, W, H) {
  const pa = project(a, m, W, H), pb = project(b, m, W, H)
  if (!Number.isFinite(pa.x) || !Number.isFinite(pb.x)) return 0
  return Math.hypot(pa.x - pb.x, pa.y - pb.y)
}

/*
 * 기준 길이가 화면에서 px 일 때의 표시 수준. 0: 글자 없음, 1: 값만, 2: 이름까지.
 * small 미만이면 0, full 이상이면 2, 그 사이면 1
 */
export function detailLevel(px, { small = 14, full = 56 } = {}) {
  if (!(px >= small)) return 0
  return px >= full ? 2 : 1
}

/*
 * 글자 하나가 화면에서 차지하는 상자. item: { x, y, w, h, anchor('center' | 'above' | 'below'), dy, align('center' | 'left' | 'right') }
 * above 는 기준점 위에, below 는 아래에 놓는다. dy 는 추가로 내리는 px. align 이 left 면 기준점에서 오른쪽으로, right 면 왼쪽으로 쓴다(w 의 양쪽 여백 2px 를 뺀다)
 */
export function labelBox(item, pad = 0) {
  const w = item.w, h = item.h
  const off = item.anchor === 'above' ? -h / 2 - 4 : item.anchor === 'below' ? h / 2 + 4 : 0
  const cy = item.y + off + (item.dy || 0)
  const cx = item.x + (item.align === 'left' ? w / 2 - 2 : item.align === 'right' ? -(w / 2 - 2) : 0)
  return { x0: cx - w / 2 - pad, y0: cy - h / 2 - pad, x1: cx + w / 2 + pad, y1: cy + h / 2 + pad, cx, cy }
}

function overlaps(a, b) { return a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1 }

/*
 * 겹치지 않게 남길 글자를 고른다. items: { id, x, y, w, h, priority, depth, inside, anchor, dy }
 * 우선순위가 높은 것부터, 같으면 가까운 것(depth 가 작은 것)부터, 같으면 id 순으로 놓는다. 화면 밖이거나 이미 놓인 상자와 겹치면 뺀다.
 * 반환: 남긴 항목에 box 를 붙인 배열(놓은 순서)
 */
export function placeLabels(items, { pad = 2, W = Infinity, H = Infinity } = {}) {
  const order = items.filter((it) => it.inside !== false && Number.isFinite(it.x) && Number.isFinite(it.y))
    .slice().sort((a, b) => (b.priority || 0) - (a.priority || 0) || (a.depth ?? 0) - (b.depth ?? 0) || String(a.id).localeCompare(String(b.id)))
  const kept = []
  for (const it of order) {
    const box = labelBox(it, pad)
    if (box.x0 + pad < 0 || box.y0 + pad < 0 || box.x1 - pad > W || box.y1 - pad > H) continue
    if (kept.some((k) => overlaps(k.box, box))) continue
    kept.push({ ...it, box })
  }
  return kept
}

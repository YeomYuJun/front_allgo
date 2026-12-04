// 구성 줄 배치. 줄 순서대로 area(main, side) 별 열에 쌓고 열 안 높이는 weight 비례로 나눈다.
// 너비 560 이상이고 두 열에 모두 줄이 있으면 2열(main 66%), 아니면 main 뒤에 side 를 이어 한 열.
// 여백과 비율은 traceViews/genericRenderer.js 의 layoutBoxes 와 같다.

export const PAD = 12
export const GAP = 16
export const TWO_COL_MIN_W = 560
export const MAIN_RATIO = 0.66

function stackColumn(list, x, y, w, h, out) {
  const total = list.reduce((s, it) => s + it.weight, 0)
  const free = h - GAP * (list.length - 1)
  let cy = y
  for (const it of list) {
    const bh = (free * it.weight) / total
    out[it.i] = { x, y: cy, w, h: bh }
    cy += bh + GAP
  }
}

/*
 * items: [{ area: 'main' | 'side', weight }] (구성 줄 순서).
 * 반환: items 와 같은 순서의 상자 배열 [{ x, y, w, h }].
 */
export function layoutBoxes(items, W, H) {
  const out = new Array(items.length).fill(null)
  if (!items.length) return out
  const norm = items.map((it, i) => ({ i, area: it.area === 'side' ? 'side' : 'main', weight: it.weight > 0 ? it.weight : 1 }))
  const main = norm.filter((it) => it.area === 'main')
  const side = norm.filter((it) => it.area === 'side')
  const iw = W - 2 * PAD, ih = H - 2 * PAD
  if (main.length && side.length && W >= TWO_COL_MIN_W) {
    const mw = Math.round((iw - GAP) * MAIN_RATIO)
    stackColumn(main, PAD, PAD, mw, ih, out)
    stackColumn(side, PAD + mw + GAP, PAD, iw - mw - GAP, ih, out)
  } else {
    stackColumn([...main, ...side], PAD, PAD, iw, ih, out)
  }
  return out
}

/*
 * 구성 줄들의 props 를 한 장면으로 합친다.
 * entries: [{ comp, props, area? }] (구성 줄 순서). area 가 없으면 comp.area 를 쓴다.
 * 노드 key 의 줄 번호는 entries 의 색인이다. 반환은 노드 배열.
 */
export function buildScene(entries, W, H, makeEnv) {
  const boxes = layoutBoxes(entries.map((e) => ({ area: e.area || e.comp.area, weight: e.comp.weight })), W, H)
  const nodes = []
  entries.forEach((e, i) => {
    const box = boxes[i]
    if (!box || box.w < 8 || box.h < 8 || !e.props) return
    nodes.push(...e.comp.build(e.props, box, makeEnv(i)))
  })
  return nodes
}

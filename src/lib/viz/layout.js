// 구성 줄 배치. 줄 순서대로 area(main, side) 별 열에 쌓고 열 안 높이는 weight 비례로 나눈다.
// 너비 560 이상이고 두 열에 모두 줄이 있으면 2열(main 66%), 아니면 main 뒤에 side 를 이어 한 열.
// 여백과 비율은 traceViews/genericRenderer.js 의 layoutBoxes 와 같다.

export const PAD = 12
export const GAP = 16
export const TWO_COL_MIN_W = 560
export const MAIN_RATIO = 0.66

// 열 높이를 weight 비례로 나누되 cap(쓸 수 있는 최대 높이)이 몫보다 작은 줄은 cap 만 주고 남는 높이를 나머지 줄에 다시 나눈다.
// 모든 줄이 cap 에 걸려 높이가 남으면 줄 묶음을 열의 세로 가운데에 둔다.
function stackColumn(list, x, y, w, h, out) {
  const free = h - GAP * (list.length - 1)
  const heights = new Map()
  let rest = list.slice(), left = free
  while (rest.length) {
    const total = rest.reduce((s, it) => s + it.weight, 0)
    const capped = rest.filter((it) => it.cap !== null && it.cap < (left * it.weight) / total)
    if (!capped.length) {
      for (const it of rest) heights.set(it.i, (left * it.weight) / total)
      break
    }
    for (const it of capped) { heights.set(it.i, it.cap); left -= it.cap }
    rest = rest.filter((it) => !capped.includes(it))
  }
  const used = list.reduce((s, it) => s + Math.max(0, heights.get(it.i)), 0) + GAP * (list.length - 1)
  let cy = y + Math.max(0, (h - used) / 2)
  for (const it of list) {
    const bh = Math.max(0, heights.get(it.i))
    out[it.i] = { x, y: cy, w, h: bh }
    cy += bh + GAP
  }
}

/*
 * items: [{ area: 'main' | 'side', weight, cap? }] (구성 줄 순서). cap 은 그 줄이 쓰는 최대 높이(px)이고 없으면 제한이 없다.
 * 반환: items 와 같은 순서의 상자 배열 [{ x, y, w, h }].
 */
export function layoutBoxes(items, W, H) {
  const out = new Array(items.length).fill(null)
  if (!items.length) return out
  const norm = items.map((it, i) => ({ i, area: it.area === 'side' ? 'side' : 'main', weight: it.weight > 0 ? it.weight : 1, cap: it.cap > 0 ? it.cap : null }))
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
 * entries: [{ comp, props, area?, cap? }] (구성 줄 순서). area 가 없으면 comp.area 를 쓴다.
 * 노드 key 의 줄 번호는 entries 의 색인이다. 반환은 노드 배열.
 */
export function buildScene(entries, W, H, makeEnv) {
  const boxes = layoutBoxes(entries.map((e) => ({ area: e.area || e.comp.area, weight: e.comp.weight, cap: e.cap })), W, H)
  const nodes = []
  entries.forEach((e, i) => {
    const box = boxes[i]
    if (!box || box.w < 8 || box.h < 8 || !e.props) return
    nodes.push(...e.comp.build(e.props, box, makeEnv(i)))
  })
  return nodes
}

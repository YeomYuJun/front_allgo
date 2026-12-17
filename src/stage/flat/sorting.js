// 정렬하는 값들을 정면의 막대로 그린다. 비교하는 둘, 옮기는 값, 피벗, 자리가 정해진 값을 색으로 구별한다.
import { colorsOf } from '../../lib/palette.js'
import { bg, fg, stColor, wall } from '../../lib/theme.js'
import { mix, seenTone, textRoom } from './cells.js'

const WIDEST = 72 // 막대 한 자리의 가장 큰 폭
const NUMBER_MIN = 20 // 자리가 이보다 좁으면 값을 쓰지 않는다
const HEAD = 44 // 가장 높은 막대 위에 값과 피벗 글자가 놓이는 높이

const ease = (t) => 1 - (1 - t) ** 3

/* view 는 sortLab 의 view, moved 는 지금 단계의 움직임이 진행된 만큼(0~1) */
export function paintSort(c, w, h, dpr, { cur, most, locked, pivot, hot, now, was, phase }, moved) {
  const n = cur.length, [top, bottom, side] = textRoom(w), { acc } = colorsOf('sorting')
  const k = Math.floor(Math.min(WIDEST, (w - side * 2) / n) * dpr) / dpr, gap = Math.max(1, Math.round(k * 0.1 * dpr)) / dpr
  const snap = (v) => Math.round(v * dpr) / dpr, x0 = snap((w - k * n) / 2), base = snap(h - bottom)
  const tall =(v) => Math.max(2, snap(Math.abs(v) / most * (base - top - HEAD)))
  const e = ease(moved), rest = mix(wall(), fg(), 0.22), fixed = seenTone(acc, 2.3), size = Math.max(13, Math.min(18, Math.round(k * 0.34)))

  function bar(i) {
    const active = phase === 'run' && hot.includes(i)
    const compares = active && now.type === 'compare'
    const color = phase === 'done' ? fixed : active && !compares ? acc : i === pivot ? stColor('candidate') : compares ? stColor('compare') : locked.has(i) ? fixed : rest
    // 바꾼 둘은 앞 자리에서 지금 자리로 옮겨 가고, 새로 쓴 값은 앞 높이에서 자란다
    const from = active && now.type === 'swap' ? (i === now.a ? now.b : now.a) : i
    const high = active && now.type === 'write' ? tall(was) + (tall(cur[i]) - tall(was)) * e : tall(cur[i])
    const x = x0 + (from + (i - from) * e) * k, y = base - high
    // 겹쳐 지나가는 동안 두 막대가 갈려 보이게 둘레를 무대의 면으로 비운다
    if (from !== i && e < 1) { c.fillStyle = bg(); c.fillRect(x - gap / 2, y - gap / 2, k, high + gap / 2) }
    c.fillStyle = color
    c.fillRect(x, y, k - gap, high)
    if (k < NUMBER_MIN && i !== pivot) return
    c.textAlign = 'center'
    c.textBaseline = 'alphabetic'
    c.fillStyle = fg()
    c.font = `600 ${size}px Pretendard, sans-serif`
    if (k >= NUMBER_MIN) c.fillText(String(cur[i]), x + (k - gap) / 2, y - 6)
    if (i !== pivot) return
    c.font = '600 13px Pretendard, sans-serif'
    c.fillStyle = stColor('candidate')
    c.fillText('피벗', x + (k - gap) / 2, y - (k >= NUMBER_MIN ? size + 10 : 6))
  }
  for (let i = 0; i < n; i++) if (!hot.includes(i)) bar(i)
  // 움직이는 막대는 다른 막대 위에, 높은 것부터 그린다
  for (const i of [...hot].sort((a, b) => cur[b] - cur[a])) bar(i)
}

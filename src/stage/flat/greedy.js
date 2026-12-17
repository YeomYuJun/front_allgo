// 작업을 정면의 시간 축 위에 막대로 그린다. 고른 작업은 강조색 면, 버린 작업은 붉은 테두리, 살펴보는 작업은 글자색 테두리로 구별한다.
import { colorsOf } from '../../lib/palette.js'
import { bg, fg, fgMute, line2, stColor, wall } from '../../lib/theme.js'
import { END } from '../../lib/greedyLab.js'
import { tag } from '../points.js'
import { mix, textRoom } from './cells.js'

const TALLEST = 56 // 한 줄의 가장 큰 높이
const LABEL = 24 // 위의 마지막 끝과 아래의 시간 눈금이 쓰는 높이
const SIDE = 36 // 시간 축의 좌우 여백. 막대 밖에 쓰는 시각이 들어간다
const GRIP = 10 // 막대의 끝을 잡는 폭

/* 작업 n개를 놓을 자리 */
export function fitLanes(n, w, h, dpr = 1) {
  const [top, bottom] = textRoom(w), snap = (v) => Math.round(v * dpr) / dpr, room = h - top - bottom - LABEL * 2
  const step = Math.floor(Math.min(TALLEST, room / n) * dpr) / dpr, gap = Math.max(2, Math.round(step * 0.2 * dpr) / dpr)
  const x0 = SIDE, wide = w - x0 * 2, y0 = snap(top + LABEL + (room - step * n) / 2)
  return {
    step, gap, y0, end: y0 + step * n,
    x: (t) => snap(x0 + t / END * wide),
    time: (x) => (x - x0) / wide * END,
    row: (y) => Math.floor((y - y0) / step),
  }
}

/* (x, y) 아래의 작업 번호와 잡은 곳('s' 시작, 'e' 끝, 'm' 가운데). 없으면 null */
export function pickTask(at, x, y, { tasks, lanes }) {
  const i = lanes[at.row(y)]
  if (i === undefined) return null
  const a = at.x(tasks[i].s), b = at.x(tasks[i].e), grip = Math.min(GRIP, (b - a) / 4)
  if (x < a - GRIP || x > b + GRIP) return null
  return { i, part: x < a + grip ? 's' : x > b - grip ? 'e' : 'm' }
}

/* rows 는 작업마다 지금 놓인 줄(소수 가능), picked 와 over 는 고른 작업과 가리킨 작업의 번호 */
export function paintGreedy(c, at, { tasks, rows, seen, phase, picked, over }) {
  const { acc } = colorsOf('greedy'), by = new Map(seen.map((d) => [d.idx, d])), now = phase === 'scan' ? seen.at(-1)?.idx : -1
  const rest = mix(wall(), fg(), 0.14), reject = mix(bg(), stColor('reject'), 0.82), edge = mix(bg(), stColor('reject'), 0.5), left = mix(bg(), stColor('reject'), 0.12), tall = at.step - at.gap

  c.lineWidth = 1
  c.strokeStyle = line2()
  c.beginPath()
  for (let t = 0; t <= END; t += 10) { c.moveTo(at.x(t) + 0.5, at.y0 - 6); c.lineTo(at.x(t) + 0.5, at.end + 4) }
  c.stroke()
  c.font = '500 13px Pretendard, sans-serif'
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.fillStyle = fgMute()
  for (let t = 0; t <= END; t += 20) c.fillText(String(t), at.x(t), at.end + 15)

  tasks.forEach(({ s, e }, i) => {
    const d = by.get(i), x = at.x(s), long = at.x(e) - x, y = at.y0 + rows[i] * at.step + at.gap / 2
    c.fillStyle = d ? (d.accepted ? acc : left) : rest
    c.fillRect(x, y, long, tall)
    if (d && !d.accepted) { c.strokeStyle = edge; c.lineWidth = 1.5; c.strokeRect(x + 0.75, y + 0.75, long - 1.5, tall - 1.5) }
    if (i === now) { c.strokeStyle = fg(); c.lineWidth = 3; c.strokeRect(x - 1.5, y - 1.5, long + 3, tall + 3) }
    const held = i === picked || i === over, ink = d ? (d.accepted ? bg() : reject) : fg()
    if (held && long > 24) { c.fillStyle = ink; for (const g of [x + 4, x + long - 7]) c.fillRect(g, y + tall * 0.22, 3, tall * 0.56) }
    if (tall >= 14 && long >= 34) {
      c.font = '600 13px Pretendard, sans-serif'
      c.textAlign = 'left'
      c.fillStyle = ink
      c.fillText(`t${i}`, x + 12, y + tall / 2 + 1)
    }
    if (i !== picked) return
    tag(c, String(s), x - 8, y + tall / 2 + 1, 'right', '600 13px Pretendard, sans-serif')
    tag(c, String(e), x + long + 8, y + tall / 2 + 1, 'left', '600 13px Pretendard, sans-serif')
  })

  // 마지막으로 고른 작업이 끝나는 때
  const last = seen.at(-1)?.lastEnd
  if (last === undefined) return
  const x = at.x(last)
  c.setLineDash([5, 4])
  c.strokeStyle = acc
  c.lineWidth = 2
  c.beginPath()
  c.moveTo(x, at.y0 - 6)
  c.lineTo(x, at.end + 4)
  c.stroke()
  c.setLineDash([])
  tag(c, `마지막 끝 ${last}`, Math.max(at.x(0) + 36, Math.min(x, at.x(END) - 36)), at.y0 - 16, 'center')
}

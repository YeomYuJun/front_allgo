// 정면에서 보는 칸의 자리와 색. 좌표는 CSS px 이고, 칸의 변은 화면 화소에 맞춰 흐려지지 않는다.
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))

/* 색 a 에서 b 쪽으로 t 만큼 간 색 */
export function mix(a, b, t) {
  const p = rgb(a), q = rgb(b)
  return `rgb(${p.map((v, i) => Math.round(v + (q[i] - v) * t)).join(' ')})`
}

export const SEEN ='#1a575c' // 점 그림의 어두운 쪽 색과 같다
/* 지나온 칸의 색. t 는 0~1 이고 클수록 강조색에 가깝다. 1 까지는 흰 숫자가 4.5:1 로 읽힌다 */
export const seenTone = (acc, t) => mix(SEEN, acc, 0.04 + 0.18 * t)

/* 무대에 겹친 글자가 쓰는 위, 아래, 옆의 여백. StageSlot 의 flat 배치와 짝이다 */
export function textRoom(w) {
  if (w < 800) return [44, 104, 8]
  return w < 1000 ? [76, 76, 24] : [52, 76, 24]
}

/* 무대 w x h 에 cols x rows 칸을 놓는다. 칸의 크기는 most 를 넘지 않는다. room 은 위, 아래, 옆의 여백 */
export function fitCells(cols, rows, w, h, dpr = 1, most = Infinity, room = textRoom(w)) {
  const [top, bottom, side] = room, snap = (v) => Math.round(v * dpr) / dpr
  const k = Math.max(1, Math.floor(Math.min(most, (w - side * 2) / cols, (h - top - bottom) / rows) * dpr)) / dpr
  const gap = Math.max(1, Math.round(k * 0.05 * dpr)) / dpr
  const x0 = snap((w - k * cols) / 2), y0 = snap(top + (h - top - bottom - k * rows) / 2)
  const left = (u) => x0 + u % cols * k, up = (u) => y0 + Math.floor(u / cols) * k

  return {
    k, gap, x0, y0, left, up,
    mid: (u) => [left(u) + (k - gap) / 2, up(u) + (k - gap) / 2],
    /* (x, y) 아래의 칸. 격자 밖이면 -1 */
    at(x, y) {
      const c = Math.floor((x - x0) / k), r = Math.floor((y - y0) / k)
      return c >= 0 && c < cols && r >= 0 && r < rows ? r * cols + c : -1
    },
    fill(c, u, color) { c.fillStyle = color; c.fillRect(left(u), up(u), k - gap, k - gap) },
    /* 칸 안쪽에 그리는 테두리 */
    outline(c, u, color, width) {
      c.strokeStyle = color
      c.lineWidth = width
      c.strokeRect(left(u) + width / 2, up(u) + width / 2, k - gap - width, k - gap - width)
    },
    text(c, u, text, color, size) {
      const [x, y] = this.mid(u)
      c.font = `600 ${size}px Pretendard, sans-serif`
      c.textAlign = 'center'
      c.textBaseline = 'middle'
      c.fillStyle = color
      c.fillText(text, x, y + size * 0.06)
    },
  }
}

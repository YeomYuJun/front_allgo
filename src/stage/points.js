// 점 그림을 만드는 데 쓰는 공통 함수와, 무대 위에 겹치는 2D 캔버스의 글자와 표시
export const TAU = Math.PI * 2
export const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x))

/* 소수 d 자리. 음수는 수식과 같은 빼기 기호로 쓴다 */
export function num(v, d = 2) {
  const t = Math.abs(v).toFixed(d)
  return (v < 0 && +t ? '−' : '') + t
}

/*
 * 조각들의 무게(w)대로 점 N개를 나눠 배열을 채운다.
 * 조각의 f(조각 안 번호, 조각의 점 개수) 는 [x, y, z, 밝기, 순서] 를 돌려준다.
 */
export function fill(N, parts) {
  const out = new Float32Array(N * 5), total = parts.reduce((a, q) => a + q.w, 0)
  let i = 0, acc = 0
  for (const q of parts) {
    acc += q.w
    const end = Math.min(N, Math.round(N * acc / total)), n = end - i
    for (let j = 0, o = i * 5; j < n; j++, o += 5) {
      const p = q.f(j, n)
      out[o] = p[0]; out[o + 1] = p[1]; out[o + 2] = p[2]; out[o + 3] = p[3]; out[o + 4] = p[4]
    }
    i = end
  }
  return out
}

/* 정사각형 안에 점 n개를 고르게 놓을 때 j 번째 점의 자리(0~1) */
export function tile(j, n) {
  const m = Math.ceil(Math.sqrt(n))
  return [(j % m + 0.5) / m, (Math.floor(j / m) + 0.5) / Math.ceil(n / m)]
}

/* a 에서 b 까지의 선분 조각 */
export function segment(w, a, b, v, s = -1) {
  return { w, f: (j, n) => { const t = (j + 0.5) / n; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, v, s] } }
}

const PANEL = '#0c1618', FG = '#e6edea' // --panel, --fg

export function dot(c, p, r, fillColor, stroke) {
  c.beginPath()
  c.arc(p[0], p[1], r, 0, TAU)
  if (fillColor) { c.fillStyle = fillColor; c.fill() }
  if (stroke) { c.strokeStyle = stroke; c.lineWidth = 2; c.stroke() }
}

/* 그림 위에서 읽히도록 어두운 테두리를 두른 글자 */
export function tag(c, text, x, y, align = 'left', font = '500 14px Pretendard, sans-serif') {
  c.font = font
  c.textAlign = align
  c.textBaseline = 'middle'
  c.lineWidth = 4
  c.lineJoin = 'round'
  c.strokeStyle = 'rgba(12,22,24,.9)'
  c.strokeText(text, x, y)
  c.fillStyle = FG
  c.fillText(text, x, y)
}

export const INK = { panel: PANEL, fg: FG }

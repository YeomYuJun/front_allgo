// 이어진 선 하나를 점으로 놓는다. 길이로 나눠 놓아 어디서나 굵기가 같다.

/* 무대 길이 1 에 놓을 점 개수. 무대의 픽셀 높이에 맞춰 화면 크기가 달라도 선의 밝기가 비슷하다 */
export function linePitch(height, dpr = 1) {
  const h = height * Math.min(dpr, 1.75)
  return 0.65 * h / Math.max(1, h / 900)
}

/*
 * xs, ys 의 0..m 번째를 잇는 선을 out 의 from 번째 점부터 count 개로 놓는다.
 * pitch 는 길이 1 의 점 개수다. 남는 점은 선 위에 겹쳐 끈다.
 * look(u) 는 목록 안의 자리(0~1)를 받아 [밝기, 순서] 를 돌려준다.
 */
export function polyline(out, from, count, xs, ys, m, z, pitch, look, wide = 0.0022) {
  const cum = new Float32Array(m + 1)
  for (let i = 1; i <= m; i++) cum[i] = cum[i - 1] + Math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1])
  const used = Math.min(count, Math.round(cum[m] * pitch))
  let k = 0
  for (let i = 0, o = from * 5; i < count; i++, o += 5) {
    const on = i < used, d = used ? (on ? i + 0.5 : (i - used) % used + 0.5) / used * cum[m] : 0
    if (d < cum[k]) k = 0
    while (k < m - 1 && cum[k + 1] < d) k++
    const n = m ? k + 1 : 0, len = cum[n] - cum[k] || 1, u = (d - cum[k]) / len
    const dx = xs[n] - xs[k], dy = ys[n] - ys[k], e = (i % 3 - 1) * wide / len
    out[o] = xs[k] + dx * u - dy * e
    out[o + 1] = ys[k] + dy * u + dx * e
    out[o + 2] = z
    const [v, s] = on ? look(m ? (k + u) / m : 0) : [-0.05, -1]
    out[o + 3] = v
    out[o + 4] = s
  }
  return used
}

/* 점들 [x, y] 를 지나는 매끄러운 곡선(Catmull-Rom). 점 사이를 per 개로 나눈 xs, ys 와 마지막 번호 m 을 돌려준다 */
export function smooth(list, per = 6) {
  const n = list.length - 1, m = Math.max(0, n * per), xs = new Float32Array(m + 1), ys = new Float32Array(m + 1)
  if (!list.length) return { xs, ys, m }
  const mid = (a, b, c, d, t) => b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)))
  for (let i = 0; i < n; i++) {
    const a = list[Math.max(0, i - 1)], b = list[i], c = list[i + 1], d = list[Math.min(n, i + 2)]
    for (let j = 0; j < per; j++) {
      xs[i * per + j] = mid(a[0], b[0], c[0], d[0], j / per)
      ys[i * per + j] = mid(a[1], b[1], c[1], d[1], j / per)
    }
  }
  xs[m] = list[n][0]
  ys[m] = list[n][1]
  return { xs, ys, m }
}

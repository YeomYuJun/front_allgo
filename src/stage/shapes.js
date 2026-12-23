// 홈에서 쓰는 그림 24개(첫 화면 하나와 실험 23종)를 점 N개로 계산한다. 점마다 x, y, z, 밝기(0~1), 선 위의 위치(0~1, 빛이 흐르는 방향).
// 좌표는 화면 높이의 절반을 1 로 본다. 모두 그 실험이 실제로 계산하는 식이다.
export function createShapes(N) {
  let sd = 7
  const rnd = () => { sd = (sd * 16807) % 2147483647; return sd / 2147483647 }
  const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x)), TAU = Math.PI * 2
  // L 개의 선에 점을 고르게 나눈다. f(선 번호, 선 위 위치 0~1, 점 번호) => [x, y, z, 밝기, 흐름 위치]
  const lines = (L, f) => { const o = new Float32Array(N * 5), m = N / L; for (let i = 0; i < N; i++) { const l = Math.min(L - 1, Math.floor(i / m)); o.set(f(l, clamp((i - l * m) / m), i), i * 5) } return o }
  const sad = (x, y) => (x * x - y * y) * 0.42
  const saddle = (l, t, n) => { const a = -1.5 + 3 * ((l % n) / (n - 1)), b = -1.5 + 3 * t, [x, y] = l < n ? [a, b] : [b, a], z = sad(x, y); return [x, z, y, clamp(0.36 + z * 0.62), t * 0.5 + l * 0.013] }

  // 흩어진 점은 띠 순서로 세워 둔다. 선으로 된 그림과 이어질 때 덩어리째 움직인다
  const comb = (o) => { const ix = Array.from({ length: N }, (_, i) => i), key = (i) => { const b = Math.floor((o[i * 5] + 3) * 18); return b * 10 + (b % 2 ? o[i * 5 + 1] : -o[i * 5 + 1]) }, ks = ix.map(key); ix.sort((a, b) => ks[a] - ks[b]); const r = new Float32Array(N * 5); ix.forEach((j, i) => r.set(o.subarray(j * 5, j * 5 + 5), i * 5)); return r }

  const S = {}
  S.hero = () => lines(112, (l, t) => saddle(l, t, 56))

  S.plotter = () => {
    // 같은 곡면 위를 경사하강법이 내려간다. 시작점 20개
    const P = []
    for (let k = 0; k < 20; k++) { let x = (k - 9.5) / 9.5 * 1.35, y = 0.05 * (k % 2 ? 1 : -1); const p = [[x, y]]; for (let i = 0; i < 400; i++) { x -= 0.02 * 2 * x * 0.84; y += 0.02 * 2 * y * 0.84; if (Math.abs(y) > 1.5) break; p.push([x, y]) } P.push(p) }
    return lines(112, (l, t) => {
      if (l < 72) { const q = saddle(l, t, 36); q[3] *= 0.5; return q }
      const p = P[(l - 72) % 20], u = t * (p.length - 1), i = Math.min(p.length - 2, Math.floor(u)), f = u - i, x = p[i][0] + (p[i + 1][0] - p[i][0]) * f, y = p[i][1] + (p[i + 1][1] - p[i][1]) * f, e = l < 92 ? 0 : 0.008
      return [x + e, sad(x, y) + 0.012, y, 0.95, t]
    })
  }

  S.fourier = () => lines(60, (l, t) => {
    // 항을 하나씩 늘린 부분합 60줄을 뒤로 늘어놓는다
    const x = -2.2 + 4.4 * t, K = l + 1; let y = 0
    for (let k = 0; k < K; k++) { const n = 2 * k + 1; y += Math.sin(n * x * 2.4) / n }
    return [x, y * 4 / Math.PI * 0.42, -1.5 + 3 * l / 59, clamp(0.2 + 0.62 * Math.abs(y) + (l < 6 ? 0.2 : 0)), t * 0.7 + l * 0.006]
  })

  S.fouriertransform = () => lines(70, (l, t) => {
    // 감는 주파수를 0.5 에서 8 까지 올리며 감은 곡선을 쌓는다. 성분이 3 과 7 이라 그 자리에서 한쪽으로 치우친다
    const f = 0.5 + 7.5 * l / 69, T = t * 2, v = 1.2 + Math.cos(TAU * 3 * T) + 0.5 * Math.cos(TAU * 7 * T), a = -TAU * f * T, near = Math.exp(-((f - 3) ** 2) * 6) + Math.exp(-((f - 7) ** 2) * 6)
    return [-2 + 4 * l / 69, v * 0.36 * Math.sin(a), v * 0.36 * Math.cos(a), clamp(0.26 + near * 0.7), t]
  })

  S.fractal = () => {
    // 만델브로 경계. 오래 버틴 점일수록 높고 밝다
    const o = new Float32Array(N * 5); let i = 0
    while (i < N) {
      const cx = -2.15 + 2.85 * rnd(), cy = -1.25 + 2.5 * rnd(); let x = 0, y = 0, n = 0
      while (n < 160 && x * x + y * y < 16) { const q = x * x - y * y + cx; y = 2 * x * y + cy; x = q; n++ }
      const h = clamp(Math.log(n / 3) / Math.log(40))
      if (n === 160 ? rnd() > 0.05 : rnd() > 0.05 + h * h * 1.6) continue
      o.set(n === 160 ? [(cx + 0.65) * 1.05, cy * 1.05, -0.02, 0.12, rnd()] : [(cx + 0.65) * 1.05, cy * 1.05, h * 0.34, 0.14 + h * 0.86, h], i * 5); i++
    }
    return comb(o)
  }

  S.montecarlo = () => comb(lines(1, (l, t) => { const x = rnd() * 2 - 1, y = rnd() * 2 - 1, r = Math.hypot(x, y); return [x * 1.02, y * 1.02, (t - 0.5) * 0.5, r < 1 ? 0.5 + 0.4 * r ** 8 : 0.14, rnd()] }))

  S.bezier = () => {
    // de Casteljau 작도선을 t 마다 남기면 곡선이 포락선으로 드러난다
    const P = [[-1.9, -0.75, 0.5], [-0.75, 1.35, -0.5], [0.65, -1.35, -0.4], [1.9, 0.8, 0.5]], mix = (a, b, u) => a.map((v, i) => v + (b[i] - v) * u)
    return lines(240, (l, t) => {
      const u = (l % 80) / 79, ab = mix(P[0], P[1], u), bc = mix(P[1], P[2], u), cd = mix(P[2], P[3], u), k = Math.floor(l / 80)
      const a1 = mix(ab, bc, u), b1 = mix(bc, cd, u), p = k === 0 ? mix(ab, bc, t) : k === 1 ? mix(bc, cd, t) : mix(a1, b1, t), d = Math.abs(t - u)
      return [...p, clamp((k === 2 ? 0.34 : 0.2) + 0.75 * Math.exp(-d * d * 160)), t]
    })
  }

  // 그래디언트 노이즈
  const pm = Array.from({ length: 256 }, (_, i) => i); for (let i = 255; i > 0; i--) { const j = Math.floor(rnd() * (i + 1));[pm[i], pm[j]] = [pm[j], pm[i]] }
  const noise = (x, y) => {
    const X = Math.floor(x), Y = Math.floor(y), fx = x - X, fy = y - Y, s = (t) => t * t * t * (t * (t * 6 - 15) + 10)
    const g = (i, j, dx, dy) => { const a = pm[(pm[(X + i) & 255] + Y + j) & 255] / 256 * TAU; return Math.cos(a) * dx + Math.sin(a) * dy }
    const u = s(fx), v = s(fy), a = g(0, 0, fx, fy), b = g(1, 0, fx - 1, fy), c = g(0, 1, fx, fy - 1), d = g(1, 1, fx - 1, fy - 1)
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v
  }
  S.flowfield = () => {
    const L = 700, M = 120, T = []
    for (let l = 0; l < L; l++) { let x = -2.5 + 5 * rnd(), y = -1.35 + 2.7 * rnd(); const p = []; for (let i = 0; i < M; i++) { p.push([x, y]); const a = noise(x * 0.75 + 9, y * 0.75 + 4) * TAU * 1.15; x += Math.cos(a) * 0.011; y += Math.sin(a) * 0.011 } T.push(p) }
    return lines(L, (l, t) => { const u = t * (M - 1), i = Math.min(M - 2, Math.floor(u)), f = u - i, a = T[l][i], b = T[l][i + 1]; return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, ((l * 37) % 100) / 100 * 0.7 - 0.35, 0.16 + 0.7 * t * (0.55 + (l % 7) / 14), t + (l * 0.618) % 1] })
  }

  // 무게(점 개수의 비)가 다른 조각들로 그림을 채운다. 조각의 f(조각 안 번호, 조각의 점 개수) => 점 하나
  const parts = (P) => { const o = new Float32Array(N * 5), W = P.reduce((a, q) => a + q.w, 0); let i = 0, acc = 0; for (const q of P) { acc += q.w; const e = Math.min(N, Math.round(N * acc / W)), n = e - i; for (let j = 0; j < n; j++) o.set(q.f(j, n), (i + j) * 5); i = e } return o }
  const tile = (j, n) => { const m = Math.ceil(Math.sqrt(n)); return [(j % m + 0.5) / m, (Math.floor(j / m) + 0.5) / Math.ceil(n / m)] }
  const seg = (x0, y0, z0, x1, y1, z1, v, s) => ({ w: Math.hypot(x1 - x0, y1 - y0, z1 - z0), f: (j, n) => { const t = (j + 0.5) / n; return [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, z0 + (z1 - z0) * t, v, typeof s === 'function' ? s(t) : s] } })
  // 가로 C 칸, 세로 R 칸 판의 격자선
  const board = (C, R, e, v, k) => { const g = []; for (let c = 0; c <= C; c++) g.push(seg((c - C / 2) * e, 0, -R / 2 * e, (c - C / 2) * e, 0, R / 2 * e, v, -1)); for (let r = 0; r <= R; r++) g.push(seg(-C / 2 * e, 0, (r - R / 2) * e, C / 2 * e, 0, (r - R / 2) * e, v, -1)); g.forEach((q) => { q.w *= k }); return g }

  S.life = () => {
    // 고스퍼 글라이더 총. 30세대마다 같은 모양으로 돌아오며 글라이더를 하나씩 내보낸다
    const C = 42, R = 26, W = 90, H = 80, e = 0.062, G = 30; let g = new Uint8Array(W * H)
    const gun = ['........................O...........', '......................O.O...........', '............OO......OO............OO', '...........O...O....OO............OO', 'OO........O.....O...OO..............', 'OO........O...O.OO....O.O...........', '..........O.....O.......O...........', '...........O...O....................', '............OO......................']
    gun.forEach((r, y) => [...r].forEach((c, x) => { if (c === 'O') g[(y + 3) * W + x + 2] = 1 }))
    const P = board(C, R, e, 0.2, 1)
    for (let k = 0; k < 150; k++) {
      const n = new Uint8Array(W * H)
      for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { let q = 0; for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) if (a || b) q += g[(y + a) * W + x + b]; const v = g[y * W + x]; n[y * W + x] = q === 3 || (v && q === 2) ? 1 : 0
        if (v && k >= 120 && x < C && y < R) { const s = (k - 120) / G; P.push({ w: 0.16, f: (j, m) => { const [a, b] = tile(j, m); return [(x + 0.1 + a * 0.8 - C / 2) * e, 0, (y + 0.1 + b * 0.8 - R / 2) * e, 0.8, s] } }) } }
      g = n
    }
    return parts(P)
  }

  // 미로: 벽을 파서 만들고, 길이 여럿이 되게 벽 몇 개를 더 튼다
  const maze = (C, R, holes) => {
    const w = new Uint8Array(C * R).fill(1), st = [[1, 1]]; w[C + 1] = 0
    while (st.length) { const [x, y] = st[st.length - 1], o = [[2, 0], [-2, 0], [0, 2], [0, -2]].filter(([a, b]) => x + a > 0 && x + a < C - 1 && y + b > 0 && y + b < R - 1 && w[(y + b) * C + x + a]); if (!o.length) { st.pop(); continue } const [a, b] = o[Math.floor(rnd() * o.length)]; w[(y + b / 2) * C + x + a / 2] = 0; w[(y + b) * C + x + a] = 0; st.push([x + a, y + b]) }
    for (let k = 0; k < holes;) { const x = 1 + Math.floor(rnd() * (C - 2)), y = 1 + Math.floor(rnd() * (R - 2)), i = y * C + x; if (w[i] && ((!w[i - 1] && !w[i + 1]) || (!w[i - C] && !w[i + C]))) { w[i] = 0; k++ } }
    return w
  }
  const DIR = [[1, 0], [0, 1], [-1, 0], [0, -1]]
  const mazeParts = (w, C, R, e) => {
    const P = [], X = (x) => (x - C / 2) * e, Z = (y) => (y - R / 2) * e, h = 0.075
    for (let y = 0; y < R; y++) for (let x = 0; x < C; x++) if (w[y * C + x]) {
      P.push({ w: 0.5, f: (j, n) => { const [a, b] = tile(j, n); return [X(x + a), h, Z(y + b), 0.2, -1] } })
      if (y === R - 1 || !w[(y + 1) * C + x]) P.push({ w: 0.28, f: (j, n) => [X(x + (j % 8 + 0.5) / 8), h * (j + 0.5) / n, Z(y + 1), 0.1, -1] })
    }
    return { P, X, Z }
  }
  // 칸 중심을 잇는 굵은 선. s 는 순서에 따라 s0 에서 s1 까지
  const trail = (cells, X, Z, y, s0, s1, v) => { const P = []; for (let i = 1; i < cells.length; i++) for (const d of [-0.05, 0, 0.05]) { const a = cells[i - 1], b = cells[i], h = a[1] === b[1]; P.push({ ...seg(X(a[0] + 0.5) + (h ? 0 : d * 0.1), y(a), Z(a[1] + 0.5) + (h ? d * 0.1 : 0), X(b[0] + 0.5) + (h ? 0 : d * 0.1), y(b), Z(b[1] + 0.5) + (h ? d * 0.1 : 0), v, (t) => s0 + (s1 - s0) * (i - 1 + t) / (cells.length - 1)), w: 0.5 }) } return P }

  S.bfs = () => {
    const C = 33, R = 21, e = 0.082, w = maze(C, R, 46), st = (R >> 1 | 1) * C + 3, D = new Int16Array(C * R).fill(-1), pr = [], q = [st]; D[st] = 0
    for (let i = 0; i < q.length; i++) for (const [a, b] of DIR) { const n = q[i] + a + b * C; if (!w[n] && D[n] < 0) { D[n] = D[q[i]] + 1; pr[n] = q[i]; q.push(n) } }
    const goal = (R - 2) * C + C - 2, mx = Math.max(...D), { P, X, Z } = mazeParts(w, C, R, e), path = []
    for (let c = goal; c !== undefined; c = pr[c]) path.push([c % C, Math.floor(c / C)])
    q.forEach((i) => { const x = i % C, y = Math.floor(i / C), s = D[i] / mx; P.push({ w: 1, f: (j, n) => { const [a, b] = tile(j, n); return [X(x + 0.08 + a * 0.84), 0, Z(y + 0.08 + b * 0.84), 0.42 + 0.22 * s, s] } }) })
    P.push(...trail(path, X, Z, () => 0.03, 1.02, 1.22, 1)); return parts(P)
  }

  S.pathfinding = () => {
    // 드문 벽 사이에서 A* 가 확정한 칸을 확정한 순서대로 켠다. 확정한 영역은 도착점 쪽으로 좁게 뻗는다
    const C = 33, R = 21, e = 0.082, w = new Uint8Array(C * R), st = (R >> 1) * C + 3, goal = (R >> 1) * C + C - 4
    for (let i = 0; i < C * R; i++) { const x = i % C, y = Math.floor(i / C); w[i] = x === 0 || y === 0 || x === C - 1 || y === R - 1 ? 1 : 0 }
    for (const [x, y0, y1] of [[10, 4, 13], [18, 8, 17], [25, 3, 12]]) for (let y = y0; y <= y1; y++) w[y * C + x] = 1
    const far = (i) => Math.abs(i % C - goal % C) + Math.abs(Math.floor(i / C) - Math.floor(goal / C))
    const G = new Int16Array(C * R).fill(-1), done = new Uint8Array(C * R), pr = [], open = [st], seen = []; G[st] = 0
    while (open.length) {
      let k = 0; open.forEach((c, j) => { const a = G[c] + far(c), b = G[open[k]] + far(open[k]); if (a < b || (a === b && far(c) < far(open[k]))) k = j })
      const c = open.splice(k, 1)[0]; if (done[c]) continue
      done[c] = 1; seen.push(c); if (c === goal) break
      for (const [a, b] of DIR) { const n = c + a + b * C; if (!w[n] && !done[n] && (G[n] < 0 || G[c] + 1 < G[n])) { G[n] = G[c] + 1; pr[n] = c; open.push(n) } }
    }
    const { P, X, Z } = mazeParts(w, C, R, e), path = []
    for (let c = goal; c !== undefined; c = pr[c]) path.unshift([c % C, Math.floor(c / C)])
    seen.forEach((i, k) => { const x = i % C, y = Math.floor(i / C), s = k / seen.length; P.push({ w: 1, f: (j, n) => { const [a, b] = tile(j, n); return [X(x + 0.08 + a * 0.84), 0, Z(y + 0.08 + b * 0.84), 0.42 + 0.22 * s, s] } }) })
    P.push(...trail(path, X, Z, () => 0.03, 1.02, 1.22, 1)); return parts(P)
  }

  S.dfs = () => {
    // 들어간 때와 되돌아 나온 때를 함께 담는다. 되돌아 나온 칸은 어두워진다.
    // 도착점 반대쪽부터 살펴보고, 되돌아 나온 칸이 절반쯤 되는 미로가 나올 때까지 다시 만든다
    const C = 33, R = 21, e = 0.082, goal = (R - 2) * C + C - 2, BACK = [[-1, 0], [0, -1], [0, 1], [1, 0]]; let w, on, off, t
    for (let n = 0; n < 200; n++) {
      w = maze(C, R, 0); on = {}; off = {}; t = 0; const sk = [C + 1]; on[C + 1] = t++
      while (sk[sk.length - 1] !== goal) { const c = sk[sk.length - 1], n = BACK.map(([a, b]) => c + a + b * C).find((k) => !w[k] && on[k] === undefined); if (n === undefined) { off[c] = t++; sk.pop() } else { on[n] = t++; sk.push(n) } }
      const v = Object.keys(on).length, d = Object.keys(off).length / v; if (v > 200 && v < 300 && d > 0.45 && d < 0.6) break
    }
    const { P, X, Z } = mazeParts(w, C, R, e)
    Object.keys(on).forEach((k) => { const x = k % C, y = Math.floor(k / C), o = off[k] === undefined ? 1.9 : off[k] / t; P.push({ w: 1.2, f: (j, n) => { const [a, b] = tile(j, n); return [X(x + 0.08 + a * 0.84), 0, Z(y + 0.08 + b * 0.84), 0.62 + Math.floor(o * 200), on[k] / t] } }) })
    return parts(P)
  }

  S.dp = () => {
    // 칸의 높이가 그 칸까지 모을 수 있는 최댓값이다
    const C = 15, R = 10, e = 0.17, a = Array.from({ length: C * R }, () => 1 + Math.floor(rnd() * 9)), d = []
    for (let i = 0; i < C * R; i++) { const u = i >= C ? d[i - C] : -1, l = i % C ? d[i - 1] : -1; d[i] = a[i] + Math.max(u, l, 0) }
    const mx = d[C * R - 1], h = (i) => d[i] / mx * 0.8, X = (x) => (x - C / 2) * e, Z = (y) => (y - R / 2) * e, P = board(C, R, e, 0.14, 0.4), path = []
    for (let i = C * R - 1; i >= 0;) { path.push([i % C, Math.floor(i / C)]); const u = i >= C ? d[i - C] : -1, l = i % C ? d[i - 1] : -1; i = u < 0 && l < 0 ? -1 : u > l ? i - C : i - 1 }
    d.forEach((_, i) => { const x = i % C, y = Math.floor(i / C), s = i / (C * R), v = 0.24 + 0.4 * d[i] / mx, g = 0.07
      P.push({ w: 1, f: (j, n) => { const [p, q] = tile(j, n); return [X(x + g + p * (1 - 2 * g)), h(i), Z(y + g + q * (1 - 2 * g)), v, s] } })
      P.push({ w: 0.5 + 2.2 * h(i), f: (j, n) => { const [p, q] = tile(j, n), f = j % 2, u = g + p * (1 - 2 * g); return f ? [X(x + u), h(i) * q, Z(y + 1 - g), v * 0.5, s] : [X(x + 1 - g), h(i) * q, Z(y + u), v * 0.3, s] } }) })
    P.push(...trail(path, X, Z, (c) => h(c[1] * C + c[0]) + 0.03, 1.02, 1.22, 1).map((q) => ({ ...q, w: 1.4 }))); return parts(P)
  }

  S.greedy = () => {
    // 끝나는 순서로 늘어놓은 작업. 앞에서 고른 것과 겹치지 않으면 고른다
    const n = 26, J = Array.from({ length: n }, () => { const a = rnd() * 0.88, b = Math.min(1, a + 0.05 + rnd() * 0.2); return [a, b] }).sort((a, b) => a[1] - b[1]); let end = -1
    const P = [], X = (t) => -1.45 + 2.9 * t, Z = (i) => (i - n / 2) * 0.075
    for (let k = 0; k <= 10; k++) P.push({ ...seg(X(k / 10), 0, Z(-0.6), X(k / 10), 0, Z(n + 0.4), 0.12, -1), w: 0.5 })
    J.forEach(([a, b], i) => { const ok = a >= end; if (ok) end = b; const y = ok ? 0.1 : 0; P.push({ w: (b - a) * 14, f: (j, m) => { const c = Math.ceil(m / 9), p = (Math.floor(j / 9) + 0.5) / c, q = (j % 9 + 0.5) / 9, t = a + (b - a) * p; return [X(t), y, Z(i + 0.14 + q * 0.72), ok ? 0.8 : 0.11, t] } })
      if (ok) P.push({ w: 0.7, f: (j, m) => { const t = (j + 0.5) / m; return [X(j % 2 ? a : b), y * t, Z(i + 0.5), 0.6, b] } }) })
    return parts(P)
  }

  S.lissajous = () => lines(48, (l, t) => { const d = l / 47 * Math.PI, u = t * TAU; return [Math.sin(3 * u + d) * 1.35, Math.sin(2 * u) * 0.92, Math.cos(3 * u + d) * 0.75, 0.2 + 0.7 * Math.abs(Math.cos(d * 0.5 + u)) ** 3, t + l * 0.01] })

  S.pendulum = () => {
    // 처음 각도를 0.0004 씩 다르게 준 이중 진자 40개
    const L = 40, M = 900, T = []
    const acc = ([a, b, u, v]) => { const d = a - b, m = 3 - Math.cos(2 * d), g = 9.8; return [u, v, (-3 * g * Math.sin(a) - g * Math.sin(a - 2 * b) - 2 * Math.sin(d) * (v * v + u * u * Math.cos(d))) / m, (2 * Math.sin(d) * (2 * u * u + 2 * g * Math.cos(a) + v * v * Math.cos(d))) / m] }
    for (let l = 0; l < L; l++) { let s = [2.1 + l * 0.0004, 2.4, 0, 0]; const p = []; for (let i = 0; i < M; i++) { for (let k = 0; k < 2; k++) { const h = 0.006, A = acc(s), B = acc(s.map((x, j) => x + A[j] * h / 2)), C = acc(s.map((x, j) => x + B[j] * h / 2)), D = acc(s.map((x, j) => x + C[j] * h)); s = s.map((x, j) => x + (A[j] + 2 * B[j] + 2 * C[j] + D[j]) * h / 6) } p.push([Math.sin(s[0]) + Math.sin(s[1]), -Math.cos(s[0]) - Math.cos(s[1])]) } T.push(p) }
    return lines(L, (l, t) => { const u = t * (M - 1), i = Math.min(M - 2, Math.floor(u)), f = u - i, a = T[l][i], b = T[l][i + 1]; return [(a[0] + (b[0] - a[0]) * f) * 0.6, (a[1] + (b[1] - a[1]) * f) * 0.6 + 0.12, 0.8 - 1.6 * t, 0.24 + 0.6 * (1 - t) ** 2 + (l === 0 ? 0.3 : 0), t] })
  }

  S.voronoi = () => {
    const P = Array.from({ length: 46 }, () => [-2.3 + 4.6 * rnd(), -1.25 + 2.5 * rnd(), rnd()]), o = new Float32Array(N * 5); let i = 0
    while (i < N) {
      const x = -2.2 + 4.4 * rnd(), y = -1.15 + 2.3 * rnd(); let a = 9, b = 9, k = 0
      P.forEach((p, j) => { const d = Math.hypot(x - p[0], y - p[1]); if (d < a) { b = a; a = d; k = j } else if (d < b) b = d })
      const e = b - a; if (rnd() > 0.10 + Math.exp(-e * 55)) continue
      o.set([x, y, P[k][2] * 0.4 - 0.2 - a * 0.5, clamp(0.16 + P[k][2] * 0.2 + 0.75 * Math.exp(-e * 60)), a * 2], i * 5); i++
    }
    return comb(o)
  }

  S.octree = () => {
    // 점이 몰린 곳일수록 잘게 쪼개진 정육면체의 모서리와 그 안의 점. 상자에 점이 3개를 넘으면 여덟으로 쪼갠다
    const pts = [], P = [], put = (c, r, n) => { for (let i = 0; i < n; i++) pts.push(c.map((v) => clamp(v + (rnd() * 2 - 1) * r, -0.97, 0.97))) }
    put([-0.5, 0.4, 0.35], 0.3, 26); put([0.55, -0.4, -0.3], 0.24, 20); put([0.25, 0.5, -0.6], 0.2, 8); put([0, 0, 0], 0.95, 10)
    const split = (c, h, d, list) => {
      const v = 0.5 - d * 0.09, s0 = rnd()
      for (let ax = 0; ax < 3; ax++) for (const u of [-1, 1]) for (const t of [-1, 1]) {
        const a = [0, 0, 0], b = [0, 0, 0]; a[ax] = -h; b[ax] = h; a[(ax + 1) % 3] = b[(ax + 1) % 3] = u * h; a[(ax + 2) % 3] = b[(ax + 2) % 3] = t * h
        P.push(seg(c[0] + a[0], c[1] + a[1], c[2] + a[2], c[0] + b[0], c[1] + b[1], c[2] + b[2], v, (k) => s0 + k * 0.25))
      }
      if (list.length <= 3 || d >= 4) return
      for (let o = 0; o < 8; o++) { const m = [0, 1, 2].map((k) => c[k] + (o >> k & 1 ? h / 2 : -h / 2)); split(m, h / 2, d + 1, list.filter((p) => p.every((x, k) => (x >= c[k]) === !!(o >> k & 1)))) }
    }
    split([0, 0, 0], 1, 0, pts)
    for (const p of pts) P.push({ w: 0.55, f: () => [p[0] + (rnd() - 0.5) * 0.035, p[1] + (rnd() - 0.5) * 0.035, p[2] + (rnd() - 0.5) * 0.035, 0.95, rnd()] })
    return parts(P)
  }

  S.crypto = () => {
    // 곡선 y² = x³ − x + 1 위의 두 점 P, Q 를 잇는 직선이 곡선과 다시 만나는 점을 x축에 대칭하면 P + Q 다
    const f = (x) => x * x * x - x + 1, X0 = -1.3247, X1 = 2.05, k = 0.36, at = (x, y) => [(x - 0.36) * k * 1.6, y * k]
    const P = [-1.2, Math.sqrt(f(-1.2))], Q = [0.4, -Math.sqrt(f(0.4))], m = (Q[1] - P[1]) / (Q[0] - P[0])
    const rx = m * m - P[0] - Q[0], ry = P[1] + m * (rx - P[0]), line = (x) => P[1] + m * (x - P[0])
    // 가지는 x축과 만나는 쪽에서 점이 촘촘하다. 그쪽이 화면에서 가장 많이 휜다
    const branch = (up) => ({ w: 5, f: (j, n) => { const t = (j + 0.5) / n, x = X0 + (X1 - X0) * t * t, y = Math.sqrt(Math.max(0, f(x))); return [...at(x, up * y), 0, 0.8, t] } })
    const blob = (p, v) => ({ w: 0.5, f: () => { const r = 0.045 * Math.sqrt(rnd()), a = rnd() * TAU, q = at(p[0], p[1]); return [q[0] + r * Math.cos(a), q[1] + r * Math.sin(a), 0, v, rnd()] } })
    return parts([
      branch(1), branch(-1),
      seg(...at(-1.75, line(-1.75)), 0, ...at(X1, line(X1)), 0, 0.42, (t) => t),
      seg(...at(rx, ry), 0, ...at(rx, -ry), 0, 0.42, (t) => 1 + t * 0.3),
      blob(P, 0.95), blob(Q, 0.95), blob([rx, ry], 0.7), blob([rx, -ry], 1),
    ])
  }

  S.segtree = () => {
    // 16칸 배열의 세그먼트 트리. 노드는 맡은 구간의 폭만큼의 가로선이고, 구간 2~13 의 질의가 값을 쓰는 노드만 밝다
    const P = [], n = 16, L = 2, R = 13, X = (i) => (i / n * 2 - 1) * 1.9
    const node = (lo, hi, d) => {
      const used = L <= lo && hi <= R, met = hi >= L && lo <= R, y = 0.95 - d * 0.42
      P.push(seg(X(lo) + 0.03, y, 0, X(hi + 1) - 0.03, y, 0, used ? 0.95 : met ? 0.4 : 0.16, d / 5))
      if (lo === hi) return used
      const m = (lo + hi) >> 1
      for (const [a, b] of [[lo, m], [m + 1, hi]]) {
        // 구간이 걸친 노드에서만 자식으로 내려가는 선이 밝다
        const x = (X(a) + X(b + 1)) / 2; P.push(seg(x, y, 0, x, y - 0.42, 0, met && !used && b >= L && a <= R ? 0.4 : 0.12, d / 5))
        node(a, b, d + 1)
      }
    }
    node(0, n - 1, 0)
    // 맨 아래는 배열. 묻는 구간의 칸이 밝다
    for (let i = 0; i < n; i++) P.push(seg(X(i) + 0.03, -0.95, 0, X(i + 1) - 0.03, -0.95, 0, i >= L && i <= R ? 0.7 : 0.16, 1))
    return parts(P)
  }

  S.backtracking = () => {
    // 8 x 8 판에서 첫 해를 찾을 때까지 퀸을 놓았다 뗀 칸. 뗀 칸은 어두워지고, 해의 퀸 여덟과 그 퀸이 공격하는 줄은 끝에 켜져 남는다
    const n = 8, e = 0.3, col = [], tried = [], P = board(n, n, e, 0.2, 0.5), X = (v) => (v - n / 2) * e; let t = 0
    const free = (r, c) => col.every((q, i) => q !== c && Math.abs(q - c) !== r - i)
    const go = (r) => { if (r === n) return true; for (let c = 0; c < n; c++) { if (!free(r, c)) continue; const k = [r, c, t++, -1]; tried.push(k); col.push(c); if (go(r + 1)) return true; col.pop(); k[3] = t++ } return false }
    go(0)
    for (const [r, c, on, off] of tried) {
      const o = off < 0 ? 1.9 : off / t, s = 1.02 + 0.2 * r / n
      P.push({ w: 1, f: (j, m) => { const [p, q] = tile(j, m); return [X(c + 0.1 + p * 0.8), 0, X(r + 0.1 + q * 0.8), 0.62 + Math.floor(o * 200), on / t] } })
      if (off >= 0) continue
      P.push({ w: 1.4, f: (j, m) => [X(c + 0.5) + (j % 3 - 1) * 0.012, 0.34 * (j + 0.5) / m, X(r + 0.5) + (Math.floor(j / 3) % 3 - 1) * 0.012, 380.95, s] })
      for (const [a, b] of [[0, 1], [1, 0], [1, 1], [1, -1], [0, -1], [-1, 0], [-1, -1], [-1, 1]]) {
        let k = 0; while (r + a * (k + 1) >= 0 && r + a * (k + 1) < n && c + b * (k + 1) >= 0 && c + b * (k + 1) < n) k++
        if (k) P.push({ ...seg(X(c + 0.5), 0.004, X(r + 0.5), X(c + 0.5 + b * k), 0.004, X(r + 0.5 + a * k), 380.3, s), w: k * e * 0.5 })
      }
    }
    return parts(P)
  }

  S.mst = () => {
    // 가까운 노드끼리 이은 그래프. 짧은 간선부터 살펴 사이클이 생기지 않는 것만 고른다(Kruskal). 고른 간선은 밝고 굵다
    const V = [[-1.5, 0.55], [-0.75, 0.85], [0.1, 0.6], [0.95, 0.9], [1.55, 0.35], [-1.2, -0.4], [-0.35, -0.15], [0.55, -0.5], [1.3, -0.75]], E = [], P = []
    for (let a = 0; a < V.length; a++) for (let b = a + 1; b < V.length; b++) { const d = Math.hypot(V[a][0] - V[b][0], V[a][1] - V[b][1]); if (d < 1.2) E.push([a, b, d]) }
    E.sort((p, q) => p[2] - q[2])
    const top = V.map((_, i) => i), find = (i) => { while (top[i] !== i) i = top[i]; return i }
    E.forEach(([a, b], k) => { const x = find(a), y = find(b), ok = x !== y; if (ok) top[x] = y; const q = seg(V[a][0], V[a][1], 0, V[b][0], V[b][1], 0, ok ? 0.9 : 0.16, k / E.length); q.w *= ok ? 2.4 : 0.7; P.push(q) })
    for (const [x, y] of V) P.push({ w: 0.45, f: (j, n) => { const t = j / n * TAU; return [x + Math.cos(t) * 0.07, y + Math.sin(t) * 0.07, 0, 0.95, 1] } })
    return parts(P)
  }
  S.bellman = () => {
    // 왼쪽은 방향 간선이 있는 그래프, 오른쪽은 모든 쌍의 거리 행렬. 경유 노드의 행과 열이 밝다
    const V = [[-1.75, 0.1], [-1.1, 0.75], [-1.05, -0.65], [-0.35, 0.05], [0.05, 0.7]], E = [[0, 1], [0, 2], [1, 3], [2, 1], [2, 3], [3, 4], [1, 4]], P = [], n = 5, k = 2, c = 0.3, x0 = 0.4, y0 = 0.75
    E.forEach(([a, b], i) => {
      const [ax, ay] = V[a], [bx, by] = V[b], d = Math.hypot(bx - ax, by - ay), ux = (bx - ax) / d, uy = (by - ay) / d, ex = bx - ux * 0.1, ey = by - uy * 0.1
      P.push(seg(ax + ux * 0.1, ay + uy * 0.1, 0, ex, ey, 0, 0.7, i / E.length))
      for (const s of [-1, 1]) P.push(seg(ex, ey, 0, ex - ux * 0.14 - uy * 0.07 * s, ey - uy * 0.14 + ux * 0.07 * s, 0, 0.9, i / E.length))
    })
    for (const [x, y] of V) P.push({ w: 0.45, f: (j, m) => { const t = j / m * TAU; return [x + Math.cos(t) * 0.08, y + Math.sin(t) * 0.08, 0, 0.95, 1] } })
    for (let r = 0; r < n; r++) for (let q = 0; q < n; q++) {
      const v = r === k || q === k ? 0.8 : (r + q) % 3 === 0 ? 0.45 : 0.18
      P.push({ w: 0.5, f: (j, m) => { const [a, b] = tile(j, m); return [x0 + (q + 0.08 + a * 0.84) * c, y0 - (r + 0.08 + b * 0.84) * c, 0, v, (r * n + q) / (n * n)] } })
    }
    return parts(P)
  }

  S.sorting = () => {
    // 병합 정렬이 끝날 때까지 값마다 자리를 옮긴 흔적
    const n = 72, v = Array.from({ length: n }, (_, i) => i); for (let i = n - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1));[v[i], v[j]] = [v[j], v[i]] }
    const R = [v.slice()]; for (let w = 1; w < n; w *= 2) { const a = R[R.length - 1], b = []; for (let i = 0; i < n; i += 2 * w) b.push(...a.slice(i, i + 2 * w).sort((x, y) => x - y)); R.push(b) }
    const pos = R.map((r) => { const p = []; r.forEach((x, i) => { p[x] = i }); return p }), K = R.length - 1
    return lines(n, (l, t) => { const u = t * K, i = Math.min(K - 1, Math.floor(u)), f = clamp((u - i - 0.18) / 0.64), s = f * f * (3 - 2 * f), p = pos[i][l] + (pos[i + 1][l] - pos[i][l]) * s; return [-2.1 + 4.2 * t, -0.95 + 1.9 * p / (n - 1), Math.sin(s * Math.PI) * (pos[i + 1][l] > pos[i][l] ? 0.16 : -0.16), 0.14 + 0.78 * l / n, t + l * 0.004] })
  }
  return S
}

// 개발용 무대 확인 예시. 직접 쓴 풀이와 입력, 삽입 목록, 구성 줄이다. 실제 게이트(runKitGate)로 기록을 만든다.
// afterLine 은 code 배열의 1부터 센 줄 번호다.

import { MAZE_EDIT } from '../../../lib/whatIf.js'

const src = (lines) => lines.join('\n')

const MAZE = {
  id: 'maze',
  title: '미로 최단 거리(BFS)',
  note: '벽은 일정한 높이로 서고, 칸은 시작점에서의 거리만큼 떠오릅니다.',
  input: '6 9\n....#....\n.##.#.##.\n.#..#..#.\n.#.###.#.\n.#.....#.\n...###...\n',
  code: [
    "const L = require('fs').readFileSync(0, 'utf8').trim().split('\\n')",
    "const [R, C] = L[0].split(' ').map(Number)",
    'const board = L.slice(1, R + 1)',
    'const dist = Array.from({ length: R }, () => new Array(C).fill(-1))',
    'const q = [[0, 0]]',
    'dist[0][0] = 0',
    'let head = 0',
    'while (head < q.length) {',
    '  const [r, c] = q[head++]',
    '  for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {',
    '    const nr = r + dr, nc = c + dc',
    "    if (nr < 0 || nc < 0 || nr >= R || nc >= C || board[nr][nc] === '#' || dist[nr][nc] >= 0) continue",
    '    dist[nr][nc] = dist[r][c] + 1',
    '    q.push([nr, nc])',
    '  }',
    '}',
    'console.log(dist[R - 1][C - 1])',
  ],
  insertions: [
    { afterLine: 6, call: "__t.rec({ wall: board.map((row) => row.split('').map((ch) => ch === '#')), dist })" },
    { afterLine: 9, call: '__t.rec({ cur: [r, c], dist, q: q.slice(head) })' },
  ],
  scene: [
    "kit.grid('dist', { title: '거리', walls: 'wall', ramp: 'dist', marks: [{ tag: 'active', at: 'cur' }, { tag: 'candidate', each: 'q' }] })",
    "kit.queue('q', { title: '큐' })",
  ],
  // 장면 안에서 입력 고치기: 거리 판의 칸을 누르면 그 칸의 벽을 바꾸고 풀이를 다시 돌린다
  edit: MAZE_EDIT,
}

const SORT = {
  id: 'sort',
  title: '삽입 정렬',
  note: '칸이 값에 비례해 떠오릅니다. 맞바꾸는 두 칸은 자리를 옮겨 그립니다.',
  input: '9\n5 2 8 1 9 3 7 4 6\n',
  code: [
    "const L = require('fs').readFileSync(0, 'utf8').trim().split('\\n')",
    "const a = L[1].split(' ').map(Number)",
    'for (let i = 1; i < a.length; i++) {',
    '  let j = i',
    '  while (j > 0 && a[j - 1] > a[j]) {',
    '    const t = a[j]; a[j] = a[j - 1]; a[j - 1] = t',
    '    j--',
    '  }',
    '}',
    "console.log(a.join(' '))",
  ],
  insertions: [
    { afterLine: 2, call: '__t.rec({ a })' },
    { afterLine: 4, call: '__t.rec({ a, i, j })' },
    { afterLine: 7, call: '__t.rec({ a, i, j })' },
  ],
  scene: [
    "kit.array('a', { title: '배열', marks: [{ tag: 'active', at: 'j' }], pointers: [{ name: 'i', at: 'i' }, { name: 'j', at: 'j' }] })",
    "kit.vars(['i', 'j'])",
  ],
}

const LCS3 = {
  id: 'lcs3',
  title: '세 문자열의 최장 공통 부분 수열',
  note: '축이 셋인 표는 층으로 쌓입니다. 채우는 층이 앞에 오고, 다른 층을 누르면 그 층이 앞으로 옵니다.',
  input: 'ABCBD\nBDCAB\nBCABD\n',
  code: [
    "const [A, B, C] = require('fs').readFileSync(0, 'utf8').trim().split('\\n')",
    'const dp = Array.from({ length: A.length + 1 }, () => Array.from({ length: B.length + 1 }, () => new Array(C.length + 1).fill(0)))',
    'for (let i = 1; i <= A.length; i++) {',
    '  for (let j = 1; j <= B.length; j++) {',
    '    for (let k = 1; k <= C.length; k++) {',
    '      if (A[i - 1] === B[j - 1] && B[j - 1] === C[k - 1]) dp[i][j][k] = dp[i - 1][j - 1][k - 1] + 1',
    '      else dp[i][j][k] = Math.max(dp[i - 1][j][k], dp[i][j - 1][k], dp[i][j][k - 1])',
    '    }',
    '  }',
    '}',
    'console.log(dp[A.length][B.length][C.length])',
  ],
  insertions: [
    { afterLine: 2, call: '__t.rec({ dp })' },
    { afterLine: 7, call: '__t.rec({ dp, i, j, k, best: dp[i][j][k] })' },
  ],
  scene: [
    "kit.grid('dp', { title: 'dp[i]', layer: 'i', pointers: [{ name: 'j,k', at: ['j', 'k'] }] })",
    "kit.vars(['i', 'j', 'k', 'best'])",
  ],
}

const DIJKSTRA = {
  id: 'dijkstra',
  title: '최단 경로(다익스트라)',
  note: '노드가 확정된 거리만큼 떠오르고 간선의 두 끝이 그 높이를 따릅니다.',
  input: '7 10\n0 1 4\n0 2 2\n1 2 1\n1 3 5\n2 3 8\n2 4 10\n3 4 2\n3 5 6\n4 6 3\n5 6 1\n',
  code: [
    "const L = require('fs').readFileSync(0, 'utf8').trim().split('\\n')",
    "const [n, m] = L[0].split(' ').map(Number)",
    "const edges = L.slice(1, m + 1).map((s) => s.split(' ').map(Number))",
    'const adj = Array.from({ length: n }, () => [])',
    'for (const [u, v, w] of edges) { adj[u].push([v, w]); adj[v].push([u, w]) }',
    'const INF = 1e9',
    'const dist = new Array(n).fill(INF)',
    'const done = new Array(n).fill(false)',
    'dist[0] = 0',
    'for (let step = 0; step < n; step++) {',
    '  let u = -1',
    '  for (let i = 0; i < n; i++) if (!done[i] && (u < 0 || dist[i] < dist[u])) u = i',
    '  if (u < 0 || dist[u] === INF) break',
    '  done[u] = true',
    '  for (const [v, w] of adj[u]) {',
    '    if (dist[u] + w < dist[v]) {',
    '      dist[v] = dist[u] + w',
    '    }',
    '  }',
    '}',
    "console.log(dist.join(' '))",
  ],
  insertions: [
    { afterLine: 9, call: '__t.rec({ edges, shown: dist.map((d) => (d === INF ? null : d)), done })' },
    { afterLine: 14, call: '__t.rec({ u, done, shown: dist.map((d) => (d === INF ? null : d)) })' },
    { afterLine: 17, call: '__t.rec({ v, shown: dist.map((d) => (d === INF ? null : d)) })' },
  ],
  scene: [
    "kit.graph('shown', { title: '거리', edges: 'edges', height: 'shown', marks: [{ tag: 'done', mask: 'done' }, { tag: 'active', at: 'u' }, { tag: 'compare', at: 'v' }] })",
    "kit.array('shown', { title: 'dist', flat: true, marks: [{ tag: 'active', at: 'u' }] })",
  ],
}

const SPACE = {
  id: 'space',
  title: '공간의 점: 가장 가까운 두 점',
  note: '점이 [x, y, z] 이면 세 번째 좌표만큼 떠오릅니다. 비교하는 두 점과 지금까지 가장 가까운 쌍을 선분으로 잇습니다.',
  input: '7\n1 1 0\n6 2 3\n3 5 6\n8 7 1\n2 8 4\n7 5 7\n5 3 5\n',
  code: [
    "const L = require('fs').readFileSync(0, 'utf8').trim().split('\\n')",
    'const n = Number(L[0])',
    "const pts = L.slice(1, n + 1).map((s) => s.split(' ').map(Number))",
    'let best = Infinity',
    'let pair = [[0, 0]]',
    'for (let i = 0; i < n; i++) {',
    '  for (let j = i + 1; j < n; j++) {',
    '    const d = (pts[i][0] - pts[j][0]) ** 2 + (pts[i][1] - pts[j][1]) ** 2 + (pts[i][2] - pts[j][2]) ** 2',
    '    if (d < best) {',
    '      best = d',
    '      pair = [[i, j]]',
    '    }',
    '  }',
    '}',
    'console.log(best)',
  ],
  insertions: [
    { afterLine: 5, call: '__t.rec({ pts })' },
    { afterLine: 8, call: '__t.rec({ i, j, pair, d })' },
    { afterLine: 11, call: '__t.rec({ pair, best })' },
  ],
  scene: [
    "kit.plane('pts', { title: '점', segments: 'pair', marks: [{ tag: 'active', at: 'i' }, { tag: 'compare', at: 'j' }] })",
    "kit.vars(['i', 'j', 'd', 'best'])",
  ],
}

const FIB = {
  id: 'fib',
  title: '재귀 호출 트리',
  note: '평면 구조입니다. 열려 있는 호출만 조금 떠오릅니다.',
  input: '5\n',
  code: [
    "const n = Number(require('fs').readFileSync(0, 'utf8').trim())",
    'let calls = 0',
    'function fib(k) {',
    '  calls++',
    '  if (k < 2) return k',
    '  return fib(k - 1) + fib(k - 2)',
    '}',
    'console.log(fib(n))',
  ],
  insertions: [
    { afterLine: 2, call: "__t.view('calls', 'tree')" },
    { afterLine: 3, call: "__t.call('calls', 'fib(' + k + ')')" },
    { afterLine: 4, call: '__t.rec({ calls })' },
  ],
  scene: [
    "kit.tree('@calls', { title: '호출' })",
    "kit.vars(['calls'])",
  ],
}

const MAGIC = {
  id: 'magic',
  title: '마방진 채우기',
  note: '평면 구조입니다. 판 한 장이 z = 0 에 놓이고, 방금 쓴 칸만 조금 떠오릅니다.',
  input: '5\n',
  code: [
    "const n = Number(require('fs').readFileSync(0, 'utf8').trim())",
    'const sq = Array.from({ length: n }, () => new Array(n).fill(0))',
    'let r = 0, c = (n - 1) / 2',
    'for (let v = 1; v <= n * n; v++) {',
    '  sq[r][c] = v',
    '  const nr = (r - 1 + n) % n, nc = (c + 1) % n',
    '  if (sq[nr][nc] !== 0) { r = (r + 1) % n } else { r = nr; c = nc }',
    '}',
    "console.log(sq.map((row) => row.join(' ')).join('\\n'))",
  ],
  insertions: [
    { afterLine: 5, call: '__t.rec({ sq, r, c, v })' },
  ],
  scene: [
    "kit.grid('sq', { title: '마방진', pointers: [{ name: 'r,c', at: ['r', 'c'] }] })",
    "kit.vars(['v', 'r', 'c'])",
  ],
}

const FLOOR = {
  ...MAZE,
  id: 'floor',
  title: '미로 최단 거리(바닥에 눕힌 판)',
  note: 'floor 옵션으로 판을 바닥에 눕혔습니다. 벽이 위로 서고 거리가 위로 쌓입니다.',
  scene: [
    "kit.grid('dist', { title: '거리', floor: true, walls: 'wall', ramp: 'dist', marks: [{ tag: 'active', at: 'cur' }, { tag: 'candidate', each: 'q' }] })",
    "kit.queue('q', { title: '큐' })",
  ],
}

const TOWER = {
  id: 'tower',
  title: '여러 층 건물의 최단 거리(3차원 BFS)',
  note: '층마다 판 하나를 바닥에 눕혀 위로 쌓습니다. 지금 꺼낸 칸의 층이 기준 높이에 옵니다.',
  input: '3 4 5\n.....\n.##..\n...#.\n.#...\n..#..\n.....\n.##..\n...#.\n#....\n..##.\n.....\n.#...\n',
  code: [
    "const L = require('fs').readFileSync(0, 'utf8').trim().split('\\n')",
    "const [H, R, C] = L[0].split(' ').map(Number)",
    'const wall = Array.from({ length: H }, (_, h) => Array.from({ length: R }, (_, r) => L[1 + h * R + r].split(\'\').map((ch) => ch === \'#\')))',
    'const dist = Array.from({ length: H }, () => Array.from({ length: R }, () => new Array(C).fill(-1)))',
    'const q = [[0, 0, 0]]',
    'dist[0][0][0] = 0',
    'let head = 0',
    'while (head < q.length) {',
    '  const [h, r, c] = q[head++]',
    '  for (const [dh, dr, dc] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {',
    '    const nh = h + dh, nr = r + dr, nc = c + dc',
    '    if (nh < 0 || nr < 0 || nc < 0 || nh >= H || nr >= R || nc >= C || wall[nh][nr][nc] || dist[nh][nr][nc] >= 0) continue',
    '    dist[nh][nr][nc] = dist[h][r][c] + 1',
    '    q.push([nh, nr, nc])',
    '  }',
    '}',
    'console.log(dist[H - 1][R - 1][C - 1])',
  ],
  insertions: [
    { afterLine: 6, call: '__t.rec({ dist })' },
    { afterLine: 9, call: '__t.rec({ dist, h, r, c, floorWall: wall[h] })' },
  ],
  scene: [
    "kit.grid('dist', { title: '층', floor: true, layer: 'h', walls: 'floorWall', pointers: [{ name: 'r,c', at: ['r', 'c'] }] })",
    "kit.vars(['h', 'r', 'c'])",
  ],
}

const GRAPH3D = {
  id: 'graph3d',
  title: '공간의 점을 잇는 최소 신장 트리(프림)',
  note: '점마다 [x, y, z] 좌표가 있습니다. coords 옵션으로 노드를 그 좌표의 공으로 놓고, 판을 바닥에 눕혀 z 가 위로 섭니다. 트리에 들어간 간선만 그립니다.',
  input: '8\n0 0 0\n6 1 2\n2 7 1\n8 8 3\n1 2 8\n7 2 9\n3 8 7\n9 9 9\n',
  code: [
    "const L = require('fs').readFileSync(0, 'utf8').trim().split('\\n')",
    'const n = Number(L[0])',
    "const pts = L.slice(1, n + 1).map((s) => s.split(' ').map(Number))",
    'const d = (a, b) => Math.round(Math.hypot(pts[a][0] - pts[b][0], pts[a][1] - pts[b][1], pts[a][2] - pts[b][2]))',
    'const INF = 1e9',
    'const best = new Array(n).fill(INF)',
    'const from = new Array(n).fill(-1)',
    'const done = new Array(n).fill(false)',
    'const tree = []',
    'best[0] = 0',
    'let total = 0',
    'for (let step = 0; step < n; step++) {',
    '  let u = -1',
    '  for (let i = 0; i < n; i++) if (!done[i] && (u < 0 || best[i] < best[u])) u = i',
    '  done[u] = true',
    '  total += best[u]',
    '  if (from[u] >= 0) tree.push([from[u], u, best[u]])',
    '  for (let v = 0; v < n; v++) {',
    '    if (!done[v] && d(u, v) < best[v]) {',
    '      best[v] = d(u, v)',
    '      from[v] = u',
    '    }',
    '  }',
    '}',
    'console.log(total)',
  ],
  insertions: [
    { afterLine: 11, call: '__t.rec({ pts, tree, done, cost: best.map((b) => (b === INF ? null : b)) })' },
    { afterLine: 17, call: '__t.rec({ u, tree, done, cost: best.map((b) => (b === INF ? null : b)) })' },
    { afterLine: 21, call: '__t.rec({ v, cost: best.map((b) => (b === INF ? null : b)) })' },
  ],
  scene: [
    "kit.graph('cost', { title: '점과 신장 트리', coords: 'pts', edges: 'tree', floor: true, marks: [{ tag: 'done', mask: 'done' }, { tag: 'active', at: 'u' }, { tag: 'compare', at: 'v' }] })",
    "kit.array('cost', { title: '트리까지 거리', flat: true, marks: [{ tag: 'active', at: 'u' }, { tag: 'compare', at: 'v' }] })",
  ],
}

// 성능 측정용 큰 장면. 입력은 시드를 둔 정수 난수로 만든다(같은 시드면 같은 입력)
function rng(seed) {
  let s = seed >>> 0
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296 }
}

// n x n 미로. 벽 비율 wallRate, 시작 칸과 끝 칸은 비운다
function gridInput(n, seed, wallRate = 0.27) {
  const r = rng(seed)
  const rows = []
  for (let i = 0; i < n; i++) {
    let row = ''
    for (let j = 0; j < n; j++) row += (i === 0 && j === 0) || (i === n - 1 && j === n - 1) || r() >= wallRate ? '.' : '#'
    rows.push(row)
  }
  return `${n} ${n}\n${rows.join('\n')}\n`
}

// BFS 거리. 거리 층이 바뀔 때만 기록해 프레임 수를 층 수로 줄인다
function bigGrid(n) {
  return {
    id: `grid${n}`,
    title: `큰 격자 ${n}x${n} BFS(성능 측정)`,
    note: `${n * n}칸 격자의 BFS 거리입니다. 거리 층이 바뀔 때마다 한 번 기록합니다.`,
    input: gridInput(n, 7 + n),
    code: [
      "const L = require('fs').readFileSync(0, 'utf8').trim().split('\\n')",
      "const [R, C] = L[0].split(' ').map(Number)",
      'const board = L.slice(1, R + 1)',
      'const dist = Array.from({ length: R }, () => new Array(C).fill(-1))',
      'const q = [[0, 0]]',
      'dist[0][0] = 0',
      'let head = 0, layer = -1',
      'while (head < q.length) {',
      '  const [r, c] = q[head++]',
      '  if (dist[r][c] !== layer) {',
      '    layer = dist[r][c]',
      '  }',
      '  for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {',
      '    const nr = r + dr, nc = c + dc',
      "    if (nr < 0 || nc < 0 || nr >= R || nc >= C || board[nr][nc] === '#' || dist[nr][nc] >= 0) continue",
      '    dist[nr][nc] = dist[r][c] + 1',
      '    q.push([nr, nc])',
      '  }',
      '}',
      'console.log(dist[R - 1][C - 1])',
    ],
    insertions: [
      { afterLine: 6, call: "__t.rec({ wall: board.map((row) => row.split('').map((ch) => ch === '#')), dist })" },
      { afterLine: 11, call: '__t.rec({ dist, layer })' },
    ],
    scene: [
      "kit.grid('dist', { title: '거리', walls: 'wall', ramp: 'dist' })",
      "kit.vars(['layer'])",
    ],
  }
}

// 공간의 점 n 개. 간선은 앞 점 가운데 가장 가까운 점(신장 트리)과, 짝수 번 점의 가장 가까운 다른 점. 가중치는 반올림한 거리
function graphInput(n, seed) {
  const r = rng(seed)
  const pts = Array.from({ length: n }, () => [Math.floor(r() * 100), Math.floor(r() * 100), Math.floor(r() * 40)])
  const d = (a, b) => Math.hypot(pts[a][0] - pts[b][0], pts[a][1] - pts[b][1], pts[a][2] - pts[b][2])
  const seen = new Set()
  const edges = []
  const add = (u, v) => {
    const k = u < v ? `${u},${v}` : `${v},${u}`
    if (u === v || seen.has(k)) return
    seen.add(k)
    edges.push([u, v, Math.max(1, Math.round(d(u, v)))])
  }
  for (let i = 1; i < n; i++) {
    let best = 0
    for (let j = 1; j < i; j++) if (d(i, j) < d(i, best)) best = j
    add(i, best)
  }
  for (let i = 0; i < n; i += 2) {
    let best = i === 0 ? 1 : 0
    for (let j = 0; j < n; j++) if (j !== i && d(i, j) < d(i, best)) best = j
    add(i, best)
  }
  return `${n} ${edges.length}\n${pts.map((p) => p.join(' ')).join('\n')}\n${edges.map((e) => e.join(' ')).join('\n')}\n`
}

// 다익스트라. 노드를 확정할 때마다 기록한다
function bigGraph(n) {
  return {
    id: `graph${n}`,
    title: `큰 그래프 ${n}노드 다익스트라(성능 측정)`,
    note: `공간의 점 ${n}개를 공으로 놓고 0번 점에서의 최단 거리를 구합니다. 노드를 확정할 때마다 한 번 기록합니다.`,
    input: graphInput(n, 11 + n),
    code: [
      "const L = require('fs').readFileSync(0, 'utf8').trim().split('\\n')",
      "const [n, m] = L[0].split(' ').map(Number)",
      "const pts = L.slice(1, n + 1).map((s) => s.split(' ').map(Number))",
      "const edges = L.slice(n + 1, n + 1 + m).map((s) => s.split(' ').map(Number))",
      'const adj = Array.from({ length: n }, () => [])',
      'for (const [u, v, w] of edges) { adj[u].push([v, w]); adj[v].push([u, w]) }',
      'const INF = 1e9',
      'const dist = new Array(n).fill(INF)',
      'const done = new Array(n).fill(false)',
      'dist[0] = 0',
      'for (let step = 0; step < n; step++) {',
      '  let u = -1',
      '  for (let i = 0; i < n; i++) if (!done[i] && (u < 0 || dist[i] < dist[u])) u = i',
      '  if (u < 0 || dist[u] === INF) break',
      '  done[u] = true',
      '  for (const [v, w] of adj[u]) if (dist[u] + w < dist[v]) dist[v] = dist[u] + w',
      '}',
      "console.log(dist.reduce((a, b) => a + (b === INF ? 0 : b), 0))",
    ],
    insertions: [
      { afterLine: 10, call: '__t.rec({ pts, edges, done, shown: dist.map((d) => (d === INF ? null : d)) })' },
      { afterLine: 16, call: '__t.rec({ u, done, shown: dist.map((d) => (d === INF ? null : d)) })' },
    ],
    scene: [
      "kit.graph('shown', { title: '거리', coords: 'pts', edges: 'edges', floor: true, marks: [{ tag: 'done', mask: 'done' }, { tag: 'active', at: 'u' }] })",
      "kit.array('shown', { title: 'dist', flat: true, marks: [{ tag: 'active', at: 'u' }] })",
    ],
  }
}

export const SAMPLES = [MAZE, FLOOR, TOWER, SORT, LCS3, DIJKSTRA, SPACE, FIB, MAGIC, GRAPH3D, bigGrid(30), bigGrid(50), bigGraph(100), bigGraph(300)]
  .map((s) => ({ ...s, code: src(s.code) }))

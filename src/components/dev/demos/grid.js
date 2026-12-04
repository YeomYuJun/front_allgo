// 개발용 예시: 미로 BFS 한 판과 LCS DP 표 한 판. states[k] 는 프레임 k개를 적용한 뒤의 이름별 값이다.

const MAZE = [
  '...#....',
  '.#.#.##.',
  '.#...#..',
  '.####.#.',
  '......#.',
]

function mazeStates() {
  const R = MAZE.length, C = MAZE[0].length
  const start = [0, 0], goal = [4, 7]
  const dist = MAZE.map((row) => [...row].map(() => null))
  const prev = new Map()
  const q = [start]
  dist[0][0] = 0
  const states = []
  const snap = (cur, path = []) => states.push({
    board: dist.map((r) => r.slice()), wall: MAZE, cur, start, goal,
    frontier: q.map((p) => p.slice()), path: path.map((p) => p.slice()),
    queue: q.map(([r, c]) => `${r},${c}`), visited: dist.flat().filter((d) => d !== null).length,
  })
  snap(null)
  while (q.length) {
    const [r, c] = q.shift()
    for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nr = r + dr, nc = c + dc
      if (nr < 0 || nc < 0 || nr >= R || nc >= C || MAZE[nr][nc] === '#' || dist[nr][nc] !== null) continue
      dist[nr][nc] = dist[r][c] + 1
      prev.set(`${nr},${nc}`, [r, c])
      q.push([nr, nc])
    }
    snap([r, c])
    if (r === goal[0] && c === goal[1]) break
  }
  const path = []
  for (let p = goal; p; p = prev.get(`${p[0]},${p[1]}`)) {
    path.unshift(p)
    snap(p, path)
  }
  return states
}

function lcsStates() {
  const A = 'ABCBDAB', B = 'BDCABA'
  const n = A.length, m = B.length
  const dp = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: m + 1 }, (_, j) => (i === 0 || j === 0 ? 0 : null)))
  const states = []
  const snap = (cell, from, ai, bj) => states.push({
    dp: dp.map((r) => r.slice()), cell, from, deps: cell ? [[cell[0] - 1, cell[1]], [cell[0], cell[1] - 1]] : [],
    a: [...A], b: [...B], ai, bj, len: dp[n][m] ?? 0,
  })
  snap(null, null, null, null)
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      let from
      if (A[i - 1] === B[j - 1]) { dp[i][j] = dp[i - 1][j - 1] + 1; from = [i - 1, j - 1] }
      else if (dp[i - 1][j] >= dp[i][j - 1]) { dp[i][j] = dp[i - 1][j]; from = [i - 1, j] }
      else { dp[i][j] = dp[i][j - 1]; from = [i, j - 1] }
      snap([i, j], from, i - 1, j - 1)
    }
  }
  return states
}

export default [
  {
    id: 'maze-bfs',
    title: '미로 BFS',
    scene: [
      { kit: 'grid', ref: 'board', opts: { title: 'maze', walls: 'wall', ramp: 'board', marks: [{ tag: 'candidate', each: 'frontier' }, { tag: 'path', each: 'path' }, { tag: 'active', at: 'cur' }], markers: [{ at: 'start', text: 'S' }, { at: 'goal', text: 'G' }] } },
      { kit: 'array', ref: 'queue', opts: { title: 'queue', area: 'side' } },
    ],
    states: mazeStates(),
  },
  {
    id: 'lcs-dp',
    title: 'LCS DP 표',
    scene: [
      { kit: 'grid', ref: 'dp', opts: { title: 'dp', marks: [{ tag: 'compare', each: 'deps' }, { tag: 'active', at: 'cell' }], links: [{ from: 'from', to: 'cell' }] } },
      { kit: 'array', ref: 'a', opts: { title: 'A', area: 'side', pointers: [{ name: 'i', at: 'ai' }] } },
      { kit: 'array', ref: 'b', opts: { title: 'B', area: 'side', pointers: [{ name: 'j', at: 'bj' }] } },
    ],
    states: lcsStates(),
  },
]

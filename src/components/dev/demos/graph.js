// 개발용 예시: 가중 그래프의 다익스트라 한 판. states[k] 는 프레임 k개를 적용한 뒤의 이름별 값이다.

const N = 7
const EDGES = [[0, 1, 4], [0, 2, 1], [2, 1, 2], [1, 3, 5], [2, 3, 8], [3, 4, 3], [2, 5, 9], [4, 5, 2], [5, 6, 1], [4, 6, 6]]
const NAMES = ['S', 'A', 'B', 'C', 'D', 'E', 'T']

function dijkstraStates() {
  const dist = new Array(N).fill(null)
  const done = []
  const via = new Array(N).fill(-1)
  const states = []
  const snap = (cur, relaxed) => states.push({
    dist: dist.slice(), edges: EDGES, names: NAMES, done: done.slice(), cur, relaxed,
    tree: via.map((p, v) => [p, v]).filter(([p]) => p >= 0),
  })
  dist[0] = 0
  snap(null, [])
  while (done.length < N) {
    let u = -1
    for (let v = 0; v < N; v++) if (!done.includes(v) && dist[v] !== null && (u < 0 || dist[v] < dist[u])) u = v
    if (u < 0) break
    const relaxed = []
    for (const [a, b, w] of EDGES) {
      for (const [x, y] of [[a, b], [b, a]]) {
        if (x !== u || done.includes(y)) continue
        if (dist[y] === null || dist[u] + w < dist[y]) { dist[y] = dist[u] + w; via[y] = u; relaxed.push([x, y]) }
      }
    }
    done.push(u)
    snap(u, relaxed)
  }
  return states
}

export default [
  {
    id: 'graph-dijkstra',
    title: '그래프 다익스트라',
    scene: [
      { kit: 'graph', ref: 'dist', opts: { title: 'graph', edges: 'edges', nodeLabels: 'names', marks: [{ tag: 'done', each: 'done' }, { tag: 'path', each: 'tree' }, { tag: 'active', at: 'cur' }] } },
      { kit: 'array', ref: 'dist', opts: { title: 'dist', area: 'side', marks: [{ tag: 'active', at: 'cur' }] } },
    ],
    states: dijkstraStates(),
  },
]

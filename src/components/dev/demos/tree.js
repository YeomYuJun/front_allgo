// 개발용 예시: 유니온 파인드의 부모 목록 한 판과 최소 힙 삽입 한 판. states[k] 는 프레임 k개를 적용한 뒤의 이름별 값이다.

function unionFindStates() {
  const n = 8
  const parent = Array.from({ length: n }, () => -1)
  const size = new Array(n).fill(1)
  const find = (x) => (parent[x] < 0 ? x : find(parent[x]))
  const states = [{ parent: parent.slice(), size: size.slice(), pair: [] }]
  for (const [a, b] of [[0, 1], [2, 3], [1, 3], [4, 5], [6, 7], [5, 7], [0, 4]]) {
    const ra = find(a), rb = find(b)
    if (ra !== rb) {
      const [big, small] = size[ra] >= size[rb] ? [ra, rb] : [rb, ra]
      parent[small] = big
      size[big] += size[small]
    }
    states.push({ parent: parent.slice(), size: size.slice(), pair: [a, b] })
  }
  return states
}

function heapStates() {
  const heap = []
  const states = [{ heap: [], cur: null }]
  for (const v of [9, 4, 7, 1, 8, 3, 2]) {
    heap.push(v)
    let i = heap.length - 1
    states.push({ heap: heap.slice(), cur: i })
    while (i > 0) {
      const p = (i - 1 - ((i - 1) % 2)) / 2
      if (heap[p] <= heap[i]) break
      ;[heap[p], heap[i]] = [heap[i], heap[p]]
      i = p
      states.push({ heap: heap.slice(), cur: i })
    }
  }
  return states
}

export default [
  {
    id: 'tree-union-find',
    title: '유니온 파인드 부모 트리',
    scene: [
      { kit: 'tree', ref: 'parent', opts: { title: 'parent', values: 'size', marks: [{ tag: 'active', each: 'pair' }] } },
      { kit: 'array', ref: 'parent', opts: { title: 'parent', area: 'side' } },
    ],
    states: unionFindStates(),
  },
  {
    id: 'tree-heap',
    title: '최소 힙 삽입',
    scene: [
      { kit: 'tree', ref: 'heap', opts: { title: 'heap', heapArray: true, marks: [{ tag: 'active', at: 'cur' }] } },
      { kit: 'array', ref: 'heap', opts: { title: 'array', area: 'side', marks: [{ tag: 'active', at: 'cur' }] } },
    ],
    states: heapStates(),
  },
]

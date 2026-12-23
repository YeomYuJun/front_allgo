// Segment Tree 의 배열, 고른 연산, 재생 상태. 그리기는 stage/flat/segtree.js, 트리의 값과 단계는 백엔드가 계산한다.
export const SEG_SIZE = { min: 4, max: 15 }
export const SEG_VALUE_MAX = 9 // 칸의 값은 1~9

const clampSize = (n) => Math.max(SEG_SIZE.min, Math.min(SEG_SIZE.max, Math.round(n)))

/**
 * @param {object} [o]
 * @param {Function} [o.onStat]  판독값이 바뀔 때
 * @param {Function} [o.onEdit]  다시 계산해야 할 때
 * @param {() => number} [o.rand]  0~1 난수
 */
export function createSegTreeLab({ onStat, onEdit, rand = Math.random } = {}) {
  const st = { speed: 3, op: 'sum' }
  let values = [], before = null // before 는 갱신 요청에 보내는, 값을 바꾸기 전의 배열
  let range = [0, 0], action = { kind: 'query' } // kind 는 query, update(index, value), build
  let nodes = [], steps = [], result = null
  let head = 0, done = 0, phase = 'idle', playing = false, version = 0
  let cur = new Map(), mark = new Map(), now = null // cur 는 노드에 지금 적힌 값, mark 는 노드의 표시
  let visited = 0, used = 0, acc = null

  const fresh = (n) => Array.from({ length: n }, () => 1 + Math.floor(rand() * SEG_VALUE_MAX))
  // 양 끝 칸을 뺀 구간. 세 가지 노드(포함, 일부 겹침, 겹치지 않음)가 모두 나온다
  const wide = (n) => [1, n - 2]

  function rewind() {
    cur = new Map(action.kind === 'build' ? [] : nodes.map((n) => [n.id, n.value]))
    mark = new Map()
    now = acc = null
    head = done = visited = used = 0
    phase = 'idle'
  }
  function apply(s) {
    now = s
    if (s.type !== 'pull') visited++
    if (s.type === 'inside') { used++; acc = s.value }
    if (s.type === 'build' || s.type === 'set' || s.type === 'pull') cur.set(s.node, s.value)
    mark.set(s.node, s.type)
  }
  function advance() {
    while (done < Math.floor(head)) apply(steps[done++])
    if (head >= steps.length) { phase = 'done'; playing = false; now = null }
  }
  function emit() {
    onStat?.({ visited, used, acc, result, progress: done, total: steps.length, nodes: nodes.length, now: now && { ...now, ...nodeOf(now.node) }, kind: action.kind, phase, playing })
  }
  const nodeOf = (id) => { const n = nodes.find((x) => x.id === id); return n ? { lo: n.lo, hi: n.hi } : {} }

  // 끝난 갱신의 결과를 트리에 옮긴다. 다음 연산은 바뀐 트리에서 시작한다
  function settle() {
    if (action.kind !== 'update') return
    for (const s of steps) if (s.type === 'set' || s.type === 'pull') { const n = nodes.find((x) => x.id === s.node); if (n) n.value = s.value }
  }
  function edit(next) {
    settle()
    action = next
    steps = []
    playing = false
    rewind()
    version++
    emit()
    onEdit?.()
  }
  function reseed(n) {
    values = fresh(n)
    range = wide(n)
    nodes = []
    edit({ kind: 'query' })
  }

  values = fresh(8)
  range = wide(8)
  emit()

  return {
    get version() { return version },
    get view() { return { values, nodes, cur, mark, now, range, action, phase, step: done } },
    get size() { return values.length },
    getState() {
      const body = { values: action.kind === 'update' ? before : values, op: st.op, action: action.kind }
      if (action.kind === 'query') { body.left = range[0]; body.right = range[1] }
      if (action.kind === 'update') { body.index = action.index; body.value = action.value }
      return body
    },
    setTrace(t) { nodes = t.nodes; steps = t.steps; result = t.result; playing = false; rewind(); version++; emit() },

    /* 구간 a~b(순서 무관)의 값을 묻는다 */
    setQuery(a, b) {
      const n = values.length, lo = Math.max(0, Math.min(a, b)), hi = Math.min(n - 1, Math.max(a, b))
      if (action.kind === 'query' && lo === range[0] && hi === range[1]) return
      range = [lo, hi]
      edit({ kind: 'query' })
    },
    /* 지금 구간으로 다시 묻는다 */
    query() { edit({ kind: 'query' }) },
    /* 칸 i 의 값을 1 올린다. 가장 큰 값 다음은 1 */
    bump(i) {
      if (i < 0 || i >= values.length) return
      settle()
      before = values.slice()
      values = values.slice()
      values[i] = values[i] % SEG_VALUE_MAX + 1
      // settle 을 한 번 더 하지 않게 단계를 먼저 비운다
      steps = []
      edit({ kind: 'update', index: i, value: values[i] })
    },
    build() { edit({ kind: 'build' }) },
    // 연산이 바뀌면 노드의 값이 모두 달라진다. 갱신을 보던 중이면 바뀐 배열로 질의부터 다시 한다
    setOp(op) { st.op = op; nodes = []; edit({ kind: action.kind === 'build' ? 'build' : 'query' }) },
    setSize(n) { reseed(clampSize(n)) },
    randomize() { reseed(values.length) },
    /* 사례가 쓰는 정해진 배열과 구간 */
    load(list, left, right) {
      values = list.slice(0, SEG_SIZE.max)
      range = [Math.max(0, left), Math.min(values.length - 1, right)]
      nodes = []
      edit({ kind: 'query' })
    },

    tick(dt, calm) {
      if (!playing || !steps.length) return
      phase = 'run'
      // 속도는 1초에 나아가는 단계 수다
      head = calm ? steps.length : Math.min(steps.length, head + dt * st.speed)
      advance()
      emit()
    },

    isPlaying: () => playing,
    play() { if (phase === 'done') rewind(); playing = true; emit() },
    pause() { playing = false; emit() },
    step() {
      playing = false
      if (!steps.length) return
      if (phase === 'done') rewind()
      phase = 'run'
      head = Math.min(steps.length, Math.floor(head) + 1)
      advance()
      emit()
    },
    reset() { playing = false; rewind(); emit() },
    setSpeed(v) { st.speed = v },
  }
}

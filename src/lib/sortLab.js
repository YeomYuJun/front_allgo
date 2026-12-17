// Sorting 의 값과 재생 상태. 그리기는 stage/plots/sorting.js, 정렬은 백엔드가 한다.
const RATE = 5 // 속도 1 이 1초에 나아가는 단계 수

export function createSortLab({ onStat, onEdit } = {}) {
  const st = { speed: 10, algorithm: 'bubble' }
  let base = [], cur = []
  let events = [], head = 0, done = 0, phase = 'idle', playing = false, version = 0
  let locked = new Set(), pivot = -1, hot = [], now = null
  let comparisons = 0, swaps = 0, writes = 0

  function rewind() {
    cur = base.slice()
    locked = new Set()
    pivot = -1
    hot = []
    now = null
    head = done = comparisons = swaps = writes = 0
    phase = 'idle'
  }
  function apply(e) {
    const { type, a, b } = e
    now = e
    if (type === 'compare') { comparisons++; hot = [a, b] }
    else if (type === 'swap') { swaps++; hot = [a, b]; [cur[a], cur[b]] = [cur[b], cur[a]] }
    else if (type === 'write') { writes++; hot = [a]; cur[a] = b }
    else if (type === 'pivot') pivot = a
    else if (type === 'lock') { locked.add(a); if (pivot === a) pivot = -1 }
  }
  function advance() {
    while (done < Math.floor(head)) apply(events[done++])
    if (head >= events.length) { phase = 'done'; playing = false; pivot = -1; hot = [] }
  }
  function emit() { onStat?.({ comparisons, swaps, writes, progress: done, total: events.length, now, phase, playing }) }
  function clearTrace() { events = []; playing = false; rewind(); emit() }

  return {
    get version() { return version },
    get values() { return base },
    get view() { return { cur, locked, pivot, hot, kind: now?.type, phase } },
    getState: () => ({ algorithm: st.algorithm, values: base }),
    setTrace(t) { events = t.events; playing = false; rewind(); version++; emit() },
    setData(values) { base = values; clearTrace(); version++; onEdit?.() },
    setAlgorithm(a) { st.algorithm = a; onEdit?.() },

    tick(dt, calm) {
      if (!playing || !events.length) return
      phase = 'run'
      head = calm ? events.length : Math.min(events.length, head + dt * st.speed * RATE)
      advance()
      emit()
    },

    isPlaying: () => playing,
    play() { if (phase === 'done') rewind(); playing = true; emit() },
    pause() { playing = false; emit() },
    step() {
      playing = false
      if (!events.length) return
      if (phase === 'done') rewind()
      phase = 'run'
      head = Math.min(events.length, Math.floor(head) + 1)
      advance()
      emit()
    },
    reset() { playing = false; rewind(); emit() },
    setSpeed(v) { st.speed = v },
  }
}

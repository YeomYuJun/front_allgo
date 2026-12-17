// Greedy 의 작업과 재생 상태. 그리기는 stage/flat/greedy.js, 고르기는 백엔드가 한다.
export const END = 100 // 시간의 끝
export const MOST = 20 // 만들 수 있는 작업의 수
const SHORTEST = 2 // 작업의 가장 짧은 길이

export function createGreedyLab({ onStat, onEdit } = {}) {
  const st = { count: 9, strategy: 'finish', speed: 2 }
  let tasks = [], lanes = [], keys = 0 // key 는 작업이 지워져도 바뀌지 않는 번호, lanes 는 위에서부터 놓을 작업 번호
  let decisions = [], optimal = null
  let head = 0, phase = 'idle', playing = false, version = 0
  let fresh = false // 다음 결과를 처음부터 재생한다
  let holding = false, order = null // 막대를 끄는 동안에는 줄의 순서를 바꾸지 않고 여기에 받아 둔다

  function emit() {
    const seen = decisions.slice(0, Math.floor(head)), now = seen.at(-1)
    onStat?.({ count: tasks.length, considered: seen.length, selected: seen.filter((d) => d.accepted).length, optimal, now, phase, playing })
  }
  function edited() { version++; emit(); onEdit?.() }
  function rewind() { head = 0; phase = 'idle' }
  function clearTrace() { decisions = []; optimal = null; playing = false; fresh = true; rewind() }
  function finish() { head = decisions.length; phase = 'done'; playing = false }
  function put(list) {
    tasks = list.map(({ s, e }) => ({ s, e, key: keys++ }))
    lanes = tasks.map((_, i) => i)
    st.count = tasks.length
    clearTrace()
    edited()
  }
  function randomize() {
    put(Array.from({ length: st.count }, () => {
      const s = Math.floor(Math.random() * (END - 14))
      return { s, e: Math.min(END, s + 6 + Math.floor(Math.random() * 26)) }
    }))
  }

  randomize()
  return {
    get version() { return version },
    get plan() { return { tasks, lanes } },
    get view() { return { seen: decisions.slice(0, Math.floor(head)), phase } },
    getState: () => ({ tasks: tasks.map(({ s, e }) => ({ s, e })), strategy: st.strategy }),

    // preserve 는 실행한 뒤에 작업이나 전략을 바꾼 경우다. 작업 하나를 고쳤으면 보던 자리를 지키고 아니면 처음부터 재생한다
    setTrace(t, preserve = false) {
      if (holding) order = t.order; else lanes = t.order
      decisions = t.decisions
      optimal = t.optimal
      if (!preserve || fresh) { rewind(); playing = preserve }
      else if (phase === 'scan') head = Math.min(head, decisions.length)
      else finish()
      fresh = false
      version++
      emit()
    },

    tick(dt, calm) {
      if (!playing || !decisions.length) return
      phase = 'scan'
      head = calm ? decisions.length : Math.min(decisions.length, head + dt * st.speed)
      if (head >= decisions.length) finish()
      emit()
    },

    isPlaying: () => playing,
    play() { if (phase === 'done') rewind(); playing = true; emit() },
    pause() { playing = false; emit() },
    step() {
      playing = false
      // 응답이 없으면 나아갈 단계도 없다
      if (!decisions.length) return
      if (phase === 'done') rewind()
      phase = 'scan'
      head = Math.min(decisions.length, Math.floor(head) + 1)
      if (head >= decisions.length) finish()
      emit()
    },
    reset() { playing = false; rewind(); emit() },
    setSpeed(v) { st.speed = v },
    setCount(n) { st.count = n; randomize() },
    setStrategy(s) { st.strategy = s; clearTrace(); edited() },
    setTasks(list) { put(list.map(([s, e]) => ({ s, e }))) },
    randomize,

    /* ---- 작업 하나를 고치기 ---- */
    hold(on) {
      holding = on
      if (on || !order) return
      lanes = order
      order = null
      version++
    },
    /* 길이를 지키며 시작을 s 로 옮긴다 */
    move(i, s) {
      const t = tasks[i], long = t.e - t.s, to = Math.max(0, Math.min(END - long, Math.round(s)))
      if (to === t.s) return
      t.s = to
      t.e = to + long
      edited()
    },
    /* 한쪽 끝('s' 나 'e')을 at 으로 옮긴다 */
    resize(i, side, at) {
      const t = tasks[i], to = side === 's' ? Math.max(0, Math.min(t.e - SHORTEST, Math.round(at))) : Math.min(END, Math.max(t.s + SHORTEST, Math.round(at)))
      if (to === t[side]) return
      t[side] = to
      edited()
    },
    /* row 번째 줄에 작업을 만들고 번호를 돌려준다. 더 만들 수 없으면 -1 */
    add(s, long, row) {
      if (tasks.length >= MOST) return -1
      const from = Math.max(0, Math.min(END - SHORTEST, Math.round(s)))
      tasks.push({ s: from, e: Math.min(END, from + long), key: keys++ })
      lanes.splice(Math.max(0, Math.min(lanes.length, row)), 0, tasks.length - 1)
      st.count = tasks.length
      edited()
      return tasks.length - 1
    },
    /* 마지막 하나는 지우지 않는다 */
    remove(i) {
      if (tasks.length < 2) return
      const down = (v) => (v > i ? v - 1 : v)
      tasks.splice(i, 1)
      lanes = lanes.filter((v) => v !== i).map(down)
      const before = decisions.slice(0, Math.floor(head)).filter((d) => d.idx === i).length
      decisions = decisions.filter((d) => d.idx !== i).map((d) => ({ ...d, idx: down(d.idx) }))
      head -= before
      st.count = tasks.length
      edited()
    },
  }
}

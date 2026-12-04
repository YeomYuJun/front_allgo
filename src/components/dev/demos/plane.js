// 개발용 예시: 점 20개의 볼록 껍질(모노톤 체인) 한 판. states[k] 는 프레임 k개를 적용한 뒤의 이름별 값이다.

const PTS = [
  [2, 1], [7, 0], [11, 2], [14, 5], [13, 9], [10, 12], [5, 11], [1, 8], [0, 4], [4, 4],
  [6, 6], [8, 3], [9, 7], [3, 7], [11, 6], [7, 9], [5, 2], [12, 4], [2, 10], [9, 10],
]

function hullStates() {
  const order = PTS.map((_, i) => i).sort((a, b) => PTS[a][0] - PTS[b][0] || PTS[a][1] - PTS[b][1])
  const cross = (o, a, b) => (PTS[a][0] - PTS[o][0]) * (PTS[b][1] - PTS[o][1]) - (PTS[a][1] - PTS[o][1]) * (PTS[b][0] - PTS[o][0])
  const states = []
  const snap = (stack, cur) => states.push({ pts: PTS, hull: stack.slice(), cur })
  const half = (seq, base) => {
    const st = base.slice()
    for (const i of seq) {
      while (st.length >= base.length + (base.length ? 1 : 2) && cross(st[st.length - 2], st[st.length - 1], i) <= 0) { st.pop(); snap(st, i) }
      st.push(i)
      snap(st, i)
    }
    return st
  }
  snap([], null)
  const lower = half(order, [])
  const full = half(order.slice().reverse().slice(1), lower)
  full.pop()
  snap(full, null)
  return states
}

export default [
  {
    id: 'plane-hull',
    title: '볼록 껍질',
    scene: [
      { kit: 'plane', ref: 'pts', opts: { title: 'points', polygon: 'hull', marks: [{ tag: 'candidate', each: 'hull' }, { tag: 'active', at: 'cur' }] } },
      { kit: 'array', ref: 'hull', opts: { title: 'stack', area: 'side' } },
    ],
    states: hullStates(),
  },
]

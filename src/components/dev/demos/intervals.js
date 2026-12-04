// 개발용 예시: 회의실 배정 그리디(intervals, map). 끝나는 시각 순으로 고르고 겹치면 버린다.
// states[k] 는 프레임 k개를 적용한 뒤의 이름별 값이다.

function meetingStates() {
  const tasks = [[1, 4], [3, 5], [0, 6], [5, 7], [3, 9], [5, 9], [6, 10], [8, 11], [8, 12], [2, 14], [12, 16]]
  const order = tasks.map((_, i) => i).sort((a, b) => tasks[a][1] - tasks[b][1])
  const picked = [], dropped = []
  const pickedAt = new Array(tasks.length).fill(null)
  let lastEnd = 0
  const states = []
  const snap = (cur) => states.push({ tasks, picked: picked.slice(), dropped: dropped.slice(), cur, lastEnd, count: picked.length, pickedAt: pickedAt.slice() })
  snap(null)
  for (const i of order) {
    if (tasks[i][0] >= lastEnd) { picked.push(i); pickedAt[i] = tasks[i][1]; lastEnd = tasks[i][1] } else dropped.push(i)
    snap(i)
  }
  return states
}

export default [
  {
    id: 'meeting-greedy',
    title: '회의실 배정 (intervals, map)',
    scene: [
      { kit: 'intervals', ref: 'tasks', opts: { title: 'meetings', sweep: 'lastEnd', sweepLabel: 'last end', marks: [{ tag: 'done', each: 'picked' }, { tag: 'reject', each: 'dropped' }, { tag: 'active', at: 'cur' }] } },
      { kit: 'map', ref: 'pickedAt', opts: { title: 'picked -> end', marks: [{ tag: 'active', at: 'cur' }] } },
      { kit: 'vars', ref: ['cur', 'lastEnd', 'count'], opts: { title: 'state' } },
    ],
    states: meetingStates(),
  },
]

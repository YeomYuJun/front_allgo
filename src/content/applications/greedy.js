// Greedy 응용 카드. preset은 Greedy.vue의 applyPreset이 해석한다 (적용 후 자동 Run).
export default [
  {
    angle: 'Case 1',
    title: '회의실 예약',
    body: '하루에 회의를 최대한 많이 배정하려면 일찍 시작하는 순서가 아니라 일찍 끝나는 순서로 수락해야 합니다. 종료가 빠를수록 남는 시간이 길어지고, 이 전략은 최적임이 증명되어 있습니다.',
    preset: { count: 12, strategy: 'finish' },
    presetLabel: 'earliest-finish 최적 보기',
  },
  {
    angle: 'Case 2',
    title: '실무의 그리디 알고리즘',
    body: 'zip의 허프만 코딩, OS의 SJF 스케줄링, 다익스트라가 모두 그리디입니다. 다만 성립 조건을 벗어나면 조용히 틀립니다. shortest 전략은 그럴듯해 보이지만 최적을 놓치는 예입니다.',
    preset: { count: 16, strategy: 'shortest' },
    presetLabel: 'shortest 전략 결과 보기',
  },
  {
    angle: 'Case 3',
    title: '교환 논증',
    body: '최적해의 첫 선택을 그리디의 첫 선택으로 바꿔도 손해가 없음을 보이면, 귀납적으로 그리디 전체가 최적임이 증명됩니다. start 전략에서는 이 논증이 성립하지 않아 반례가 바로 나옵니다.',
    preset: { count: 12, strategy: 'start' },
    presetLabel: 'start 전략 반례 보기',
  },
]

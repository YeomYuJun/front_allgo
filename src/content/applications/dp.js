// DP 응용 카드. preset은 DynamicProgramming.vue의 applyPreset이 해석한다 (적용 후 자동 Run).
export default [
  {
    angle: 'Case 1',
    title: '최적 경로의 부분 구조',
    body: '서울에서 부산까지의 최적 경로는 대전까지의 최적과 대전에서 부산까지의 최적으로 나뉩니다. 부분 문제의 최적해가 전체의 최적해를 구성한다는 이 성질이 DP가 성립하는 조건입니다.',
    preset: { size: 8, mode: 'max' },
    presetLabel: '8×8 최대 경로 보기',
  },
  {
    angle: 'Case 2',
    title: '편집 거리와 diff',
    body: 'git diff, 맞춤법 교정, DNA 서열 정렬은 모두 편집 거리 DP입니다. 이 격자와 같은 2차원 테이블을 채운 뒤 역추적해 어떤 변경이 있었는지 복원합니다.',
    preset: { size: 10, mode: 'min' },
    presetLabel: '10×10 최소 비용 경로',
  },
  {
    angle: 'Case 3',
    title: '메모이제이션의 효과',
    body: '순진한 재귀는 같은 부분 문제를 지수적으로 반복해서 풉니다. 테이블에 답을 기록하는 것만으로 시간 복잡도가 O(2ⁿ)에서 O(n²)으로 줄어듭니다.',
    preset: { size: 6, mode: 'max' },
    presetLabel: '6×6 셀 단위 관찰',
  },
]

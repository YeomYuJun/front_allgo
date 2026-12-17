// DP 응용 카드. preset은 DynamicProgramming.vue의 applyPreset이 해석한다 (적용 후 자동 Run).
export default [
  {
    angle: 'Case 1',
    title: '최적 경로의 부분 구조',
    body: '서울에서 대전을 거쳐 부산으로 가는 최적 경로는 대전까지의 최적 경로와 대전에서 부산까지의 최적 경로를 이은 것입니다. 이렇게 작은 문제의 답으로 전체의 답을 만들 수 있어야 DP를 쓸 수 있습니다.',
    preset: { size: 8, mode: 'max' },
    presetLabel: '8×8 최대 경로 보기',
  },
  {
    angle: 'Case 2',
    title: '편집 거리와 diff',
    body: '맞춤법 교정, DNA 서열 정렬, 파일 비교(diff)는 편집 거리 문제입니다. 이 격자와 같은 2차원 표를 채운 뒤 거꾸로 따라가면 무엇이 바뀌었는지 알 수 있습니다.',
    preset: { size: 10, mode: 'min' },
    presetLabel: '10×10 최소 비용 경로 보기',
  },
  {
    angle: 'Case 3',
    title: '메모이제이션의 효과',
    body: '단순한 재귀는 같은 작은 문제를 몇 번이고 다시 풀어 계산량이 지수적으로 늘어납니다. 표에 답을 적어 두면 칸마다 한 번만 계산하므로 O(n²)으로 끝납니다.',
    preset: { size: 6, mode: 'max' },
    presetLabel: '6×6 한 칸씩 보기',
  },
]

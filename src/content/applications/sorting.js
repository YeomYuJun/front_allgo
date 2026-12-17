// Sorting 응용 카드. preset은 Sorting.vue의 applyPreset이 해석한다 (적용 후 자동 Run).
export default [
  {
    angle: 'Case 1',
    title: '정렬 전략과 작업량',
    body: '하나씩 옆과 비교해 옮기는 방식(버블)과 반씩 나눠 정렬한 뒤 합치는 방식(병합)은 작업량이 다릅니다. 그 차이는 비교·이동 카운터에 수치로 나옵니다.',
    preset: { algorithm: 'bubble', preset: 'random', size: 24 },
    presetLabel: '버블 정렬 24개 보기',
  },
  {
    angle: 'Case 2',
    title: '실전 정렬 라이브러리',
    body: '파이썬의 기본 정렬인 Timsort는 실제 데이터가 대체로 거의 정렬돼 있다는 관찰에서 나왔습니다. 이 화면의 병합 정렬도 거의 정렬된 입력에서는 비교 횟수가 줄어듭니다. 이동 횟수는 그대로입니다.',
    preset: { algorithm: 'merge', preset: 'nearly', size: 64 },
    presetLabel: '거의 정렬된 값 병합하기',
  },
  {
    angle: 'Case 3',
    title: '비교 정렬의 하한',
    body: 'n개를 늘어놓는 순서는 n!가지이고, 비교 한 번으로는 많아야 절반을 걸러 냅니다. 그래서 어떤 비교 정렬도 최악의 경우 n log n번보다 적게 비교할 수 없습니다. 역순 입력의 버블 정렬은 반대쪽 끝인 O(n²)입니다.',
    preset: { algorithm: 'bubble', preset: 'reversed', size: 48 },
    presetLabel: '역순 최악 사례 보기',
  },
]

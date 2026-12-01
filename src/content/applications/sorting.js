// Sorting 응용 카드. preset은 Sorting.vue의 applyPreset이 해석한다 (적용 후 자동 Run).
export default [
  {
    angle: 'Case 1',
    title: '정렬 전략과 작업량',
    body: '한 권씩 옆과 비교해 옮기는 방식(버블)과 반씩 나눠 정렬한 뒤 합치는 방식(병합)은 작업량이 다릅니다. 비교·이동 카운터가 그 차이를 수치로 보여줍니다.',
    preset: { algorithm: 'bubble', preset: 'random', size: 24 },
    presetLabel: '버블 정렬 24개 보기',
  },
  {
    angle: 'Case 2',
    title: '실전 정렬 라이브러리',
    body: '파이썬과 자바의 기본 정렬인 Timsort는 실제 데이터가 대체로 거의 정렬되어 있다는 관찰에서 출발했습니다. nearly sorted 입력에서 병합 정렬의 이동 횟수가 크게 줄어듭니다. 입력 분포가 알고리즘 선택을 결정합니다.',
    preset: { algorithm: 'merge', preset: 'nearly', size: 64 },
    presetLabel: 'nearly sorted + merge',
  },
  {
    angle: 'Case 3',
    title: '비교 정렬의 하한',
    body: 'n개의 순열은 n!가지이고 비교 1회는 경우의 수를 절반으로만 줄입니다. 따라서 어떤 비교 정렬도 log₂(n!) ≈ n log n 미만으로 내려갈 수 없습니다. 역순 입력의 버블 정렬은 반대편 극단인 O(n²)을 보여줍니다.',
    preset: { algorithm: 'bubble', preset: 'reversed', size: 48 },
    presetLabel: '역순 최악 사례 보기',
  },
]

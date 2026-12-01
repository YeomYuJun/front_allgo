// Voronoi 응용 카드. preset은 Voronoi.vue의 applyPreset이 해석한다.
export default [
  {
    angle: 'Case 1',
    title: '기지국 커버리지와 배달 권역',
    body: '각 단말이 가장 가까운 기지국에 접속하면 서비스 권역은 보로노이 셀이 됩니다. 배달 지점의 담당 구역 분할, 상권 분석에도 같은 수학이 쓰입니다.',
    preset: { count: 24, metric: 'euclid' },
    presetLabel: '기지국 24개 재현',
  },
  {
    angle: 'Case 2',
    title: '최근접 탐색과 들로네 듀얼',
    body: '최근접 지점을 매번 전수 비교하면 O(n)입니다. 보로노이의 듀얼인 들로네 삼각분할을 미리 만들어 두면 이웃 탐색이 크게 빨라집니다. 게임의 세력권 계산과 절차적 맵 생성에도 쓰입니다.',
    preset: { count: 14, metric: 'euclid', delaunay: true },
    presetLabel: 'Delaunay 듀얼 보기',
  },
  {
    angle: 'Case 3',
    title: '거리 정의와 경계의 형태',
    body: '유클리드 거리에서 셀 경계는 두 사이트의 수직이등분선입니다. 맨해튼 거리로 바꾸면 경계가 꺾인 선이 됩니다. 거리의 정의가 기하 구조를 결정합니다.',
    preset: { count: 10, metric: 'manhattan' },
    presetLabel: '맨해튼 거리로 전환',
  },
]

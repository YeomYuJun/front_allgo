// Voronoi 응용 카드. preset은 Voronoi.vue의 applyPreset이 해석한다.
export default [
  {
    angle: 'Case 1',
    title: '기지국 커버리지와 배달 권역',
    body: '단말이 가장 가까운 기지국에 접속하면 서비스 권역은 보로노이 셀이 됩니다. 지점별 배달 구역을 나누거나 상권을 분석할 때도 같은 수학을 씁니다.',
    preset: { count: 24, metric: 'euclid' },
    presetLabel: '기지국 24개 배치하기',
  },
  {
    angle: 'Case 2',
    title: '최근접 탐색과 들로네 듀얼',
    body: '매번 모든 점과 비교해 가장 가까운 점을 찾으면 O(n)입니다. 보로노이와 짝을 이루는 들로네 삼각분할을 미리 만들어 두면 훨씬 빨리 찾습니다. 게임의 세력권 계산과 절차적 맵 생성에도 쓰입니다.',
    preset: { count: 14, metric: 'euclid', delaunay: true },
    presetLabel: 'Delaunay 듀얼 보기',
  },
  {
    angle: 'Case 3',
    title: '거리 정의와 경계의 형태',
    body: '유클리드 거리에서 영역의 경계는 두 기준점의 수직이등분선입니다. 맨해튼 거리로 바꾸면 꺾인 선이 됩니다. 거리를 재는 방법에 따라 경계의 모양이 달라집니다.',
    preset: { count: 10, metric: 'manhattan' },
    presetLabel: '맨해튼 거리로 바꾸기',
  },
]

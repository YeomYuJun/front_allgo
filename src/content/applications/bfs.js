// BFS 응용 카드. preset은 BreadthFirstSearch.vue의 applyPreset이 해석한다 (적용 후 자동 Run).
export default [
  {
    angle: 'Case 1',
    title: '무가중 최단 경로',
    body: '지하철 최소 환승, 두 사람 사이의 지인 단계 수는 모두 무가중 그래프의 최단 경로 문제로, BFS로 풀립니다. 탐색 파동이 목적지에 처음 닿는 순간의 경로가 곧 최단 경로입니다.',
    preset: { size: 40, maze: 'random' },
    presetLabel: '넓은 미로 최단 경로',
  },
  {
    angle: 'Case 2',
    title: '그래프 위의 BFS',
    body: '친구 추천의 friend-of-friend, 웹 크롤러의 링크 깊이 제한, 네트워크 브로드캐스트 홉 수 계산은 격자가 아닌 그래프 위에서 도는 BFS입니다. 8방향 이동을 켜면 이웃 정의가 결과를 바꾸는 것이 드러납니다.',
    preset: { size: 24, diag: true, maze: 'random' },
    presetLabel: '8방향 탐색 비교',
  },
  {
    angle: 'Case 3',
    title: '최단성의 근거',
    body: 'BFS는 거리 k의 셀을 모두 처리한 뒤에야 k+1로 넘어갑니다. 이 단조성 때문에 목적지에 처음 도달한 경로가 최단임이 증명됩니다. 거리 숫자를 켜면 동심원 레이어로 확인할 수 있습니다.',
    preset: { size: 24, numbers: true, maze: 'random' },
    presetLabel: '거리 레이어 보기',
  },
]

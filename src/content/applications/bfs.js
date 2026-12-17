// BFS 응용 카드. preset은 BreadthFirstSearch.vue의 applyPreset이 해석한다 (적용 후 자동 Run).
export default [
  {
    angle: 'Case 1',
    title: '가중치 없는 최단 경로',
    body: '지하철에서 가장 적게 정차하는 경로나 두 사람 사이의 지인 단계 수는 가중치 없는 그래프의 최단 경로 문제라서 BFS로 풉니다. 목적지에 처음 닿았을 때의 경로가 곧 최단 경로입니다.',
    preset: { size: 40, maze: 'random' },
    presetLabel: '넓은 미로 최단 경로 보기',
  },
  {
    angle: 'Case 2',
    title: '그래프 위의 BFS',
    body: '친구의 친구를 추천하거나, 웹 크롤러가 링크 깊이를 제한하거나, 네트워크에서 홉 수를 셀 때도 BFS를 씁니다. 격자 대신 그래프 위에서 돌 뿐입니다. 8방향 이동을 켜면 이웃이 달라져 결과도 바뀝니다.',
    preset: { size: 24, diag: true, maze: 'random' },
    presetLabel: '8방향 탐색 보기',
  },
  {
    angle: 'Case 3',
    title: '최단 경로인 이유',
    body: 'BFS는 거리 k의 칸을 모두 처리한 뒤에야 k+1로 넘어갑니다. 그래서 목적지에 처음 도달한 경로가 최단입니다. 거리 숫자를 켜면 같은 거리의 칸이 층을 이루는 것이 보입니다.',
    preset: { size: 24, numbers: true, maze: 'random' },
    presetLabel: '거리별 층 보기',
  },
]

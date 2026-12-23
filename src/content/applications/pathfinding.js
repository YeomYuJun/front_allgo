// Dijkstra and A* 응용 카드. preset 은 DijkstraAStar.vue 의 applyPreset 이 읽는다. 지형 이름은 lib/pathLab.js 의 sceneOf 가 정의한다.
export default [
  {
    title: '내비게이션의 길 찾기',
    body: '지도 앱은 출발지에서 사방으로 넓혀 가지 않습니다. 목적지까지 남은 직선 거리를 더해 목적지 쪽 교차로부터 확인합니다. 이 지도에서 다익스트라는 1057칸을, A*는 321칸을 확인하고 같은 비용 51의 길을 찾습니다.',
    preset: { scene: 'open', algo: 'astar', numbers: false, compare: true, speed: 60 },
    presetLabel: '넓은 지도에서 A*로 찾기',
  },
  {
    title: '이동 비용이 다른 지형',
    body: '게임의 유닛과 창고 로봇은 칸마다 다른 이동 비용을 받습니다. 가운데의 물을 곧장 건너면 43이 들고 위로 돌아가면 31이 듭니다. 걸음 수가 아니라 비용이 적은 칸부터 확정하므로 돌아가는 길을 찾습니다.',
    preset: { scene: 'lake', algo: 'dijkstra', numbers: true, compare: true, speed: 30 },
    presetLabel: '물을 돌아가는 길 보기',
  },
  {
    title: '추정이 빗나가는 지도',
    body: 'A*의 추정은 벽을 모릅니다. 도착점 쪽으로 열린 주머니 모양의 벽이 있으면 그 안을 다 확인한 뒤에야 돌아 나옵니다. 벽이 없을 때 20칸이면 끝나던 탐색이 여기서는 124칸이 됩니다. 그래도 다익스트라의 351칸보다 적습니다.',
    preset: { scene: 'pocket', algo: 'astar', numbers: false, compare: true, speed: 30 },
    presetLabel: '주머니에 들어가는 A* 보기',
  },
]

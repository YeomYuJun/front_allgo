// DFS 응용 카드. preset은 DepthFirstSearch.vue의 applyPreset이 해석한다 (적용 후 자동 Run).
export default [
  {
    angle: 'Case 1',
    title: '벽 짚기 미로 탈출',
    body: '한쪽 벽을 계속 짚으며 걷는 미로 탈출법은 DFS와 같은 구조입니다. 막다른 길에서 되돌아 나와 다음 갈림길을 시도하는 백트래킹이 탐색의 핵심입니다.',
    preset: { size: 40, maze: 'random' },
    presetLabel: '깊은 미로 탐색',
  },
  {
    angle: 'Case 2',
    title: '위상정렬과 순환 참조 탐지',
    body: '패키지 의존성의 설치 순서 결정과 순환 import 탐지는 DFS의 방문 상태 관리로 풉니다. 탐색이 깊어졌다가 되감기는 과정은 함수 콜스택의 동작과 같습니다.',
    preset: { size: 24, maze: 'random' },
    presetLabel: '스택 되감김 보기',
  },
  {
    angle: 'Case 3',
    title: '완전성과 비최적성',
    body: 'DFS는 경로가 존재하면 반드시 찾지만 그 경로가 최단이라는 보장은 없습니다. 같은 미로를 BFS와 비교하면 두 탐색의 차이가 경로 길이로 드러납니다.',
    preset: { size: 24, maze: 'random' },
    presetLabel: 'BFS 비교용 미로 생성',
  },
]

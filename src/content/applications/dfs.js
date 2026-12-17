// DFS 응용 카드. preset은 DepthFirstSearch.vue의 applyPreset이 해석한다 (적용 후 자동 Run).
export default [
  {
    angle: 'Case 1',
    title: '벽 짚기 미로 탈출',
    body: '한쪽 벽을 계속 짚으며 걷는 미로 탈출법은, 벽이 모두 이어진 미로에서 DFS와 같은 방식으로 움직입니다. 막다른 길에서 되돌아 나와 다음 갈림길로 들어갑니다.',
    preset: { size: 40, maze: 'random' },
    presetLabel: '깊은 미로 탐색 보기',
  },
  {
    angle: 'Case 2',
    title: '위상정렬과 순환 참조 탐지',
    body: '패키지 의존성의 설치 순서를 정하고 순환 import를 찾는 일은 DFS의 방문 상태 관리로 풉니다. 탐색은 함수 콜스택처럼 깊어졌다가 되감깁니다.',
    preset: { size: 24, maze: 'random' },
    presetLabel: '스택 되감김 보기',
  },
  {
    angle: 'Case 3',
    title: '최단을 보장하지 않는 탐색',
    body: 'DFS는 경로가 있으면 반드시 찾지만 그 경로가 최단이라는 보장은 없습니다. 같은 미로에서 BFS와 비교하면 두 탐색의 차이가 경로 길이로 드러납니다.',
    preset: { size: 24, maze: 'random' },
    presetLabel: 'BFS와 비교할 미로 만들기',
  },
]

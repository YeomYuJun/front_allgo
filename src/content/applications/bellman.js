// Bellman-Ford and Floyd-Warshall 응용 카드. preset 은 BellmanFordFloydWarshall.vue 의 applyPreset 이 읽는다.
// scene 의 이름과 그래프는 lib/bellmanLab.js 의 SCENES 가 정의한다. 글의 숫자는 그 그래프를 계산한 값이다.
export default [
  {
    title: '환전을 되풀이해 돈이 늘어나는 순서',
    body: '환율에 로그를 씌워 부호를 바꾸면 환전 한 번이 간선 하나의 가중치가 됩니다. 한 바퀴 돌아 합이 음수인 순서가 있으면 돌 때마다 돈이 늘어납니다. 이 그래프에서는 B, C, D를 한 바퀴 돌면 합이 -1이고, 4라운드를 돈 뒤의 확인 라운드에서 B에서 C로 가는 간선이 거리를 또 줄입니다.',
    preset: { scene: 'cycle', algo: 'bellman', speed: 4 },
    presetLabel: '음수 사이클 찾기',
  },
  {
    title: 'Dijkstra가 틀리는 그래프',
    body: 'Dijkstra는 거리가 가장 작은 노드를 확정하고 다시 고치지 않습니다. 이 그래프에서는 B를 2로 확정한 뒤에 C에서 B로 가는 -5 간선을 보므로 B 2, D 4, E 5로 답합니다. Bellman-Ford는 모든 간선을 4라운드 동안 거듭 완화해 B 1, D 3, E 4를 얻습니다.',
    preset: { scene: 'negative', algo: 'bellman', speed: 3 },
    presetLabel: '음수 간선에서 실행하기',
  },
  {
    title: '모든 출발지와 도착지의 거리 표',
    body: '노선도나 통신망처럼 노드가 많지 않은 그래프에서는 모든 쌍의 거리를 한 번에 표로 만들어 두고 조회합니다. Floyd-Warshall은 거쳐 갈 수 있는 노드를 A부터 하나씩 늘리며 표를 고칩니다. 이 그래프에서 A에서 F까지는 12입니다.',
    preset: { scene: 'plain', algo: 'floyd', speed: 6 },
    presetLabel: '거리 행렬 채우기',
  },
]

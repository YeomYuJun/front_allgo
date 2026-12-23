// Kruskal and Prim 응용 사례. preset 은 KruskalPrim.vue 의 applyPreset 이 읽는다. 그래프 이름은 lib/mstLab.js 의 sceneOf 가 정의한다.
export default [
  {
    title: '가장 싸게 잇는 망',
    body: '통신선이나 수도관을 깔 때는 모든 지점이 이어지기만 하면 되고 돌아가는 길은 필요 없습니다. 놓을 수 있는 구간 12개 가운데 가벼운 것부터 살펴 사이클을 만드는 구간을 버리면 구간 6개, 비용 35로 일곱 지점이 모두 이어집니다.',
    preset: { scene: 'roads', algo: 'kruskal', compress: true, speed: 2 },
    presetLabel: '가벼운 구간부터 고르기',
  },
  {
    title: '같은 묶음인지 빨리 묻기',
    body: 'Union-Find 는 두 노드가 같은 묶음에 있는지를 대표를 비교해 답합니다. 대표를 찾을 때 지나간 노드를 대표 바로 아래로 옮겨 두지 않으면 트리가 깊어집니다. 이 그래프에서 경로 압축을 끄면 포레스트의 높이가 3이 되고, 켜면 2에서 멈춥니다.',
    preset: { scene: 'deep', algo: 'kruskal', compress: false, speed: 2 },
    presetLabel: '경로 압축 없이 실행하기',
  },
  {
    title: '이어지지 않은 지역',
    body: '두 섬 사이에 놓을 수 있는 구간이 없으면 전체를 잇는 트리는 없습니다. 프림은 A에서 시작해 한쪽 섬을 다 이은 뒤 나가는 간선이 없어지면 다른 섬의 노드에서 다시 시작합니다. 결과는 트리 둘이고 가중치의 합은 24입니다.',
    preset: { scene: 'islands', algo: 'prim', compress: true, speed: 2 },
    presetLabel: '두 섬에서 프림 실행하기',
  },
]

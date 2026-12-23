// Octree Nearest Neighbor 응용 사례. preset 은 Octree.vue 의 applyPreset 이 읽는다.
// 앞에서 바꾼 값이 남지 않도록 사례마다 관련된 값을 모두 적는다. query 는 찾을 위치 [x, y, z].
export default [
  {
    title: '지도에서 가까운 곳 찾기',
    body: '지도 앱이 "근처 카페" 를 찾을 때 모든 가게까지의 거리를 재지 않습니다. 가게를 구역으로 나눠 두고, 지금 찾은 거리보다 먼 구역은 열어 보지 않습니다. 가게가 몰린 번화가일수록 구역이 잘게 쪼개집니다.',
    preset: { distribution: 'clustered', count: 600, capacity: 4, flat: true, seed: 7, query: [0.5, 0.5, 0.5], speed: 8 },
    presetLabel: '몰려 있는 점에서 찾기',
  },
  {
    title: '3차원 스캔의 점 구름',
    body: '라이다와 3D 스캐너가 찍은 점은 물체의 표면에만 있습니다. 옥트리는 점이 있는 곳만 쪼개므로 빈 공간은 큰 상자 몇 개로 남고, 표면 근처의 한 점을 찾을 때 그 주변 상자만 엽니다.',
    preset: { distribution: 'surface', count: 1500, capacity: 8, flat: false, seed: 7, query: [0.5, 0.86, 0.5], speed: 8 },
    presetLabel: '표면의 점에서 찾기',
  },
  {
    title: '가지치기가 통하지 않는 자리',
    body: '모든 점이 같은 거리에 있으면 버릴 상자가 없습니다. 원 위에 놓인 점들의 한가운데에서 찾으면 원이 거의 모든 상자와 겹쳐, 거리 계산이 전부 비교와 같아집니다.',
    preset: { distribution: 'surface', count: 600, capacity: 4, flat: true, seed: 7, query: [0.5, 0.5, 0.5], speed: 60 },
    presetLabel: '원의 한가운데에서 찾기',
  },
]

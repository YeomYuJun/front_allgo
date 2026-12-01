// Cellular Automata 응용 카드. preset은 CellularAutomata.vue의 applyPreset이 해석한다.
export default [
  {
    angle: 'Case 1',
    title: '확산 현상의 모델',
    body: '산불, 전염병, 소문의 전파는 모두 이웃의 상태가 다음 상태를 결정하는 국소 규칙의 전역 결과입니다. Seeds 규칙(B2/S∅)은 폭발적 전파의 전형적인 형태를 보여줍니다.',
    preset: { rule: 'seeds', pattern: 'random' },
    presetLabel: 'Seeds 확산 보기',
  },
  {
    angle: 'Case 2',
    title: '절차적 맵 생성',
    body: '로그라이크 게임의 동굴 맵은 무작위 노이즈에 CA 스무딩을 몇 세대 적용해 만듭니다. B/S 규칙 비트 몇 개의 차이만으로 전혀 다른 질감이 나옵니다. Day&Night 규칙이 그 예입니다.',
    preset: { rule: 'daynight', pattern: 'random' },
    presetLabel: 'Day&Night 질감 보기',
  },
  {
    angle: 'Case 3',
    title: '단순 규칙과 보편 계산',
    body: '생명 게임은 글라이더로 신호를 전달하고 충돌로 논리 게이트를 구성할 수 있어 튜링 완전합니다. 단순한 국소 규칙만으로 계산 가능한 모든 것을 계산할 수 있습니다.',
    preset: { rule: 'life', pattern: 'glider' },
    presetLabel: '글라이더 보기',
  },
]

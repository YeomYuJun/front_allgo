// 실험 23종의 이름, 경로, 한 줄 설명, 식. 홈의 목록과 소개 장면, 실험 페이지의 이전과 다음이 이 순서를 쓴다.
// eq 는 v-html 로 그리는 정적 문자열이다. classic 은 목록에서 "기본 알고리즘" 으로 묶는다.
export const ALL_LABS = [
  { key: 'plotter', name: '3D Function Plotter', route: '/plotter',
    desc: '곡면 위에서 경사하강법이 내려가는 경로를 그립니다', eq: 'z = x<sup>2</sup> − y<sup>2</sup>' },
  { key: 'fourier', name: 'Fourier Series', route: '/fourier',
    desc: '사인파를 하나씩 더하면 사각파에 가까워집니다', eq: 'f(t) = Σ a<sub>n</sub> sin(nt)' },
  { key: 'fouriertransform', name: 'Fourier Transform (DFT)', route: '/fourier-transform',
    desc: '신호를 원점 둘레에 감아 주파수 성분을 찾습니다', eq: 'X<sub>k</sub> = Σ x<sub>n</sub> e<sup>−2πikn/N</sup>' },
  { key: 'fractal', name: 'Fractal', route: '/fractal',
    desc: '점마다 식을 반복 계산해 값이 커지는 속도에 따라 색을 칠합니다', eq: 'z<sup>2</sup> + c' },
  { key: 'montecarlo', name: 'Monte Carlo', route: '/monte-carlo',
    desc: '무작위로 찍은 점의 비율로 원주율을 구합니다', eq: 'π = 4 · P(x<sup>2</sup> + y<sup>2</sup> &lt; 1)' },
  { key: 'bezier', name: 'Bézier Curves', route: '/bezier',
    desc: '제어점 사이를 거듭 나누어 곡선 위의 점을 찾습니다', eq: 'B(t) = Σ b<sub>i,n</sub>(t) P<sub>i</sub>' },
  { key: 'flowfield', name: 'Perlin Flow Field', route: '/flow',
    desc: '노이즈가 정한 방향을 따라 입자가 흐릅니다', eq: 'θ = 2π · noise(x, y)' },
  { key: 'life', name: 'Cellular Automata', route: '/cellular-automata',
    desc: '빈 칸은 이웃이 셋이면 태어나고, 산 칸은 이웃이 둘이나 셋이면 살아남습니다', eq: 'B3/S23' },
  { key: 'lissajous', name: 'Lissajous Figures', route: '/lissajous',
    desc: '수직인 두 진동을 합쳐 곡선을 그립니다', eq: 'x = sin(at + δ), y = sin(bt)' },
  { key: 'pendulum', name: 'Double Pendulum', route: '/double-pendulum',
    desc: '처음 각도가 조금만 달라도 궤적이 갈라집니다', eq: 'θ″ = f(θ, θ′)' },
  { key: 'voronoi', name: 'Voronoi Diagram', route: '/voronoi',
    desc: '평면을 어느 점에 가장 가까운지에 따라 나눕니다', eq: '|x − p<sub>i</sub>| ≤ |x − p<sub>j</sub>|' },
  { key: 'octree', name: 'Octree Nearest Neighbor', route: '/octree',
    desc: '공간을 여덟 상자로 거듭 쪼개 두고, 닿지 않는 상자는 열지 않고 가장 가까운 점을 찾습니다', eq: 'dist(q, B) &lt; r' },
  { key: 'crypto', name: 'Cryptography', route: '/cryptography',
    desc: '타원곡선, RSA, SHA-256 의 계산을 좌표평면 위 점의 이동으로 따라갑니다', eq: 'y<sup>2</sup> = x<sup>3</sup> + ax + b' },
  { key: 'sorting', name: 'Sorting', route: '/sorting',
    desc: '원소가 제자리로 옮겨 가는 과정을 정렬마다 비교합니다', eq: 'n<sup>2</sup>, n log n' },
  { key: 'bfs', name: 'Breadth-First Search', route: '/breadth-first-search', classic: true,
    desc: '가까운 칸부터 한 겹씩 넓혀 최단 경로를 찾습니다', eq: 'dist(v) = dist(u) + 1' },
  { key: 'pathfinding', name: 'Dijkstra and A*', route: '/dijkstra-a-star', classic: true,
    desc: '비용이 적은 칸부터 확인해 가장 싼 길을 찾고, 남은 거리를 더해 확인할 칸을 줄입니다', eq: 'f(v) = g(v) + h(v)' },
  { key: 'bellman', name: 'Bellman-Ford and Floyd-Warshall', route: '/bellman-ford-floyd-warshall', classic: true,
    desc: '음수 간선이 있는 그래프에서 모든 간선을 거듭 완화해 최단 거리를 구합니다', eq: 'd(v) = min(d(v), d(u) + w)' },
  { key: 'dp', name: 'Dynamic Programming', route: '/dynamic-programming', classic: true,
    desc: '표를 한 칸씩 채우고 거꾸로 따라가 최적 경로를 찾습니다',
    eq: 'd<sub>r,c</sub> = a<sub>r,c</sub> + max(d<sub>r−1,c</sub>, d<sub>r,c−1</sub>)' },
  { key: 'segtree', name: 'Segment Tree', route: '/segment-tree', classic: true,
    desc: '구간을 절반씩 나눈 트리에서 몇 개의 노드만 읽어 구간의 값을 구합니다', eq: 'O(log n)' },
  { key: 'dfs', name: 'Depth-First Search', route: '/depth-first-search', classic: true,
    desc: '끝까지 들어갔다가 막히면 되돌아옵니다', eq: '' },
  { key: 'backtracking', name: 'Backtracking', route: '/backtracking', classic: true,
    desc: '퀸을 한 행에 하나씩 놓다가 놓을 자리가 없으면 앞 행으로 되돌아갑니다', eq: 'N-Queens' },
  { key: 'greedy', name: 'Greedy Scheduling', route: '/greedy', classic: true,
    desc: '먼저 끝나는 작업부터 겹치지 않게 고릅니다', eq: 's<sub>i</sub> ≥ f<sub>j</sub>' },
  { key: 'mst', name: 'Kruskal and Prim', route: '/kruskal-prim', classic: true,
    desc: '가벼운 간선부터 사이클이 생기지 않게 골라 모든 노드를 잇습니다', eq: 'find(u) ≠ find(v)' },
]

// AI Problem Lab 은 랩 목록(ALL_LABS)과 프리렌더에 넣지 않는다.
// 모드: 개발 서버와 VITE_AI_LAB=on 은 'on'(라우트와 홈의 링크), VITE_AI_LAB=hidden 은 'hidden'(라우트만), 그 밖은 ''(라우트 없음).
// import.meta.env 를 직접 비교해야 빌드에서 상수로 접혀 꺼진 모드의 코드가 번들에서 빠진다.
export const AI_LAB_MODE = import.meta.env.DEV || import.meta.env.VITE_AI_LAB === 'on'
  ? 'on'
  : import.meta.env.VITE_AI_LAB === 'hidden' ? 'hidden' : ''
export const AI_LAB_ENABLED = AI_LAB_MODE !== ''

export const AI_LABS = AI_LAB_MODE === 'on'
  ? [{ key: 'ailab', name: 'AI Problem Lab', route: '/ai-problem-lab',
      desc: '알고리즘 문제를 붙여 넣으면 AI가 풀이를 만들어 검사하고, 실행 과정을 한 단계씩 보여줍니다' }]
  : []

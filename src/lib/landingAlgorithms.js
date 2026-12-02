const ROUTES = {
  plotter: '/plotter',
  fourier: '/fourier',
  fractal: '/fractal',
  montecarlo: '/monte-carlo',
  bezier: '/bezier',
  flowfield: '/flow',
  life: '/cellular-automata',
  lissajous: '/lissajous',
  pendulum: '/double-pendulum',
  voronoi: '/voronoi',
  bfs: '/breadth-first-search',
  dp: '/dynamic-programming',
  dfs: '/depth-first-search',
  greedy: '/greedy',
  fouriertransform: '/fourier-transform',
  sorting: '/sorting',
}

export const ALGOS = [
  { key: 'plotter', idx: '01', name: '3D Function Plotter', meta: 'Surfaces & gradient descent in 3D',
    eq: 'ƒ(x, y) = x² − y²', tags: ['3D', 'real-time', 'gradient'], route: ROUTES.plotter,
    desc: 'Render saddle points and surfaces in 3D, then run gradient descent across the landscape.' },
  { key: 'fourier', idx: '02', theme: 'cyan', name: 'Fourier Series', meta: 'Signals as sums of rotating epicycles',
    eq: 'ƒ(t) = Σ aₙ·sin(nωt)', tags: ['signal', 'harmonics'], route: ROUTES.fourier,
    desc: 'Decompose a waveform into rotating circles and watch the harmonics reconstruct the signal.' },
  { key: 'fouriertransform', idx: '02-1', sub: true, theme: 'cyan', name: 'Fourier Transform (DFT)', meta: 'Winding machine + real DFT spectrum',
    eq: 'X(f) = ∫ g(t) e^{-2πift} dt', tags: ['signal', 'spectrum'], route: ROUTES.fouriertransform,
    desc: 'Wind a signal around the origin; the centre of mass spikes where the winding frequency matches a real component.' },
  { key: 'fractal', idx: '03', name: 'Fractal', meta: 'Escape-time iteration on the complex plane',
    eq: 'z ↦ z² + c', tags: ['escape-time', 'complex'], route: ROUTES.fractal,
    desc: 'Iterate z ↦ z² + c at every point and colour it by how fast it escapes. Zoom into Mandelbrot, Julia and Burning Ship.' },
  { key: 'montecarlo', idx: '04', theme: 'amber', name: 'Monte Carlo', meta: 'Integration by random sampling',
    eq: 'π ≈ 4 · (inside / total)', tags: ['probability', 'sampling'], route: ROUTES.montecarlo,
    desc: 'Estimate areas and integrals by scattering random samples and counting what lands inside.' },
  { key: 'bezier', idx: '05', name: 'Bézier Curves', meta: 'Parametric curves via de Casteljau',
    eq: 'B(t) = Σ (ₙᵢ)(1−t)ⁿ⁻ⁱtⁱ Pᵢ', tags: ['parametric', 'spline'], route: ROUTES.bezier,
    desc: 'Shape smooth parametric curves and watch the de Casteljau construction trace each point.' },
  { key: 'flowfield', idx: '06', name: 'Perlin Flow Field', meta: 'Particles steered by smooth noise',
    eq: 'θ(x, y) = noise(x, y) · 2π', tags: ['noise', 'procedural'], route: ROUTES.flowfield,
    desc: 'Steer thousands of particles through a smooth pseudo-random vector field to reveal organic flow.' },
  { key: 'life', idx: '07', name: 'Cellular Automata', meta: "Conway's Game of Life",
    eq: 'rule  B3 / S23', tags: ['automata', 'emergence'], route: ROUTES.life,
    desc: 'Four simple birth-and-survival rules on a grid give rise to gliders, oscillators and chaos.' },
  { key: 'lissajous', idx: '08', theme: 'cyan', name: 'Lissajous Figures', meta: 'Two perpendicular oscillations',
    eq: 'x = sin(at+δ),  y = sin(bt)', tags: ['parametric', 'harmonic'], route: ROUTES.lissajous,
    desc: 'Trace the interference of two perpendicular oscillations into slowly morphing harmonic loops.' },
  { key: 'pendulum', idx: '09', name: 'Double Pendulum', meta: 'Deterministic chaos',
    eq: 'θ̈ = ƒ(θ₁, θ₂, ω)', tags: ['chaos', 'dynamics'], route: ROUTES.pendulum,
    desc: 'A minuscule change in the starting angle explodes into wildly different motion — pure chaos.' },
  { key: 'voronoi', idx: '10', name: 'Voronoi Diagram', meta: 'Regions of nearest influence',
    eq: 'V(pᵢ) = { x : |x−pᵢ| ≤ |x−pⱼ| }', tags: ['geometry', 'spatial'], route: ROUTES.voronoi,
    desc: 'Partition the plane into cells of nearest influence — the geometric dual of Delaunay.' },
  { key: 'bfs', idx: 'C1', theme: 'cyan', classic: true, draw: 'bfs', name: 'Breadth-First Search', meta: 'Shortest path on a grid maze',
    eq: 'dist(v) = dist(u) + 1', tags: ['graph', 'pathfinding'], route: ROUTES.bfs,
    desc: 'Flood a grid maze in expanding waves until the goal is reached, then retrace the shortest path.',
    cardDesc: 'Shortest path through a maze, found by expanding even rings.' },
  { key: 'dp', idx: 'C2', theme: 'cyan', classic: true, draw: 'dp', name: 'Dynamic Programming', meta: 'Grid-path DP with backtracking',
    eq: 'dp[r][c] = a[r][c] + best(↑,←)', tags: ['optimization', 'grid'], route: ROUTES.dp,
    desc: 'Fill a grid table cell by cell, then trace back the optimal max/min collecting path.',
    cardDesc: 'Fill one grid table; the optimal route reads straight back out.' },
  { key: 'dfs', idx: 'C3', theme: 'cyan', classic: true, draw: 'dfs', name: 'Depth-First Search', meta: 'Maze backtracking with an explicit stack',
    eq: 'explore deep, backtrack on dead end', tags: ['graph', 'backtracking'], route: ROUTES.dfs,
    desc: 'Dive as deep as possible, hit dead ends and unwind — the found path is rarely the shortest.',
    cardDesc: 'Dive deep, hit dead ends, backtrack — finds a path, rarely the shortest.' },
  { key: 'greedy', idx: 'C4', theme: 'cyan', classic: true, draw: 'greedy', name: 'Greedy Scheduling', meta: 'Interval scheduling / activity selection',
    eq: 'keep if start ≥ last end', tags: ['greedy', 'optimization'], route: ROUTES.greedy,
    desc: 'Scan tasks on a timeline and keep each that fits — only earliest-finish is provably optimal.',
    cardDesc: 'Grab the earliest-finishing task that still fits the timeline.' },
]

export const SORTS = [
  { key: 'sorting', idx: '01', theme: 'amber', name: 'Sorting', meta: 'Bubble vs merge vs quick, comparison by comparison',
    eq: 'O(n²)  vs  O(n log n)', tags: ['sorting', 'complexity'], route: ROUTES.sorting,
    desc: 'Race three sorting strategies over the same array and count every comparison and swap live.' },
]

export const ALL_LABS = [...ALGOS, ...SORTS]

// AI Problem Lab 은 랩 목록(ALL_LABS)과 프리렌더에 넣지 않는다.
// 모드: 개발 서버와 VITE_AI_LAB=on 은 'on'(라우트와 랜딩 카드), VITE_AI_LAB=hidden 은 'hidden'(라우트만), 그 밖은 ''(라우트 없음).
// import.meta.env 를 직접 비교해야 빌드에서 상수로 접혀 꺼진 모드의 코드가 번들에서 빠진다.
export const AI_LAB_MODE = import.meta.env.DEV || import.meta.env.VITE_AI_LAB === 'on'
  ? 'on'
  : import.meta.env.VITE_AI_LAB === 'hidden' ? 'hidden' : ''
export const AI_LAB_ENABLED = AI_LAB_MODE !== ''

export const AI_LABS = AI_LAB_MODE === 'on'
  ? [{ key: 'ailab', idx: 'AI', name: 'AI Problem Lab', meta: 'Paste a problem, replay the verified solution step by step',
      tags: ['trace replay', 'browser sandbox'], route: '/ai-problem-lab',
      desc: 'A solution is written for the pasted problem, checked against brute force in this browser, then replayed as a trace.' }]
  : []

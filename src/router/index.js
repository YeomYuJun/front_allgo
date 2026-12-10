// src/router/index.js
import { createRouter, createWebHistory } from 'vue-router';
import Landing from '../components/Landing.vue';
import { ALL_LABS, AI_LAB_ENABLED } from '../lib/landingAlgorithms.js';
import { resetTokenCache } from '../lib/theme.js';
import { sendPageview } from '../services/telemetry.js';
import { applyPageMeta } from '../composables/usePageMeta.js';

const PROBLEM_PARENTS = { knapsack: '/dynamic-programming', classroom: '/greedy' };

// 랜딩만 즉시 로드, 나머지는 라우트별 지연 로드(초기 번들 축소)
const routes = [
  {
    path: '/',
    name: 'Landing',
    component: Landing,
  },
  {
    path: '/fractal',
    name: 'Fractal',
    component: () => import('../components/Fractal.vue'),
  },
  {
    path: '/monte-carlo',
    name: 'MonteCarlo',
    component: () => import('../components/MonteCarlo.vue'),
  },
  {
    path: '/bezier',
    name: 'Bezier',
    component: () => import('../components/Bezier.vue'),
  },
  {
    path: '/cellular-automata',
    name: 'CellularAutomata',
    component: () => import('../components/CellularAutomata.vue'),
  },
  {
    path: '/double-pendulum',
    name: 'DoublePendulum',
    component: () => import('../components/DoublePendulum.vue'),
  },
  {
    path: '/lissajous',
    name: 'Lissajous',
    component: () => import('../components/Lissajous.vue'),
  },
  {
    path: '/flow',
    name: 'Flow',
    component: () => import('../components/Flow.vue'),
  },
  {
    path: '/voronoi',
    name: 'Voronoi',
    component: () => import('../components/Voronoi.vue'),
  },
  {
    path: '/fourier',
    name: 'Fourier',
    component: () => import('../components/Fourier.vue'),
  },
  {
    path: '/plotter',
    name: 'Plotter',
    component: () => import('../components/Plotter.vue'),
  },
  {
    path: '/breadth-first-search',
    name: 'BreadthFirstSearch',
    component: () => import('../components/BreadthFirstSearch.vue'),
  },
  {
    path: '/dynamic-programming',
    name: 'DynamicProgramming',
    component: () => import('../components/DynamicProgramming.vue'),
  },
  {
    path: '/depth-first-search',
    name: 'DepthFirstSearch',
    component: () => import('../components/DepthFirstSearch.vue'),
  },
  {
    path: '/greedy',
    name: 'Greedy',
    component: () => import('../components/Greedy.vue'),
  },
  {
    path: '/fourier-transform',
    name: 'FourierTransform',
    component: () => import('../components/FourierTransform.vue'),
  },
  {
    path: '/sorting',
    name: 'Sorting',
    component: () => import('../components/Sorting.vue'),
  },
  // 문제 예시 화면은 열지 않는다. 옛 주소는 상위 알고리즘 페이지로 보낸다.
  {
    path: '/problems/:problemId',
    redirect: (to) => PROBLEM_PARENTS[to.params.problemId] ?? '/',
  },
  ...(AI_LAB_ENABLED
    ? [{
      path: '/ai-problem-lab',
      name: 'AiProblemLab',
      component: () => import('../components/AiProblemLab.vue'),
    }]
    : []),
  // 개발 서버에서만 여는 시각화 키트 확인 화면과 3차원 장면 확인 화면
  ...(import.meta.env.DEV
    ? [
      { path: '/dev/viz', name: 'VizDemo', component: () => import('../components/dev/VizDemo.vue') },
      { path: '/dev/scene3d', name: 'Scene3dDemo', component: () => import('../components/dev/Scene3dDemo.vue') },
      { path: '/dev/stage', name: 'StageLab', component: () => import('../components/dev/StageLab.vue') },
      { path: '/dev/gfx', name: 'GfxLab', component: () => import('../components/dev/GfxLab.vue') },
    ]
    : []),
  {
    path: '/privacy',
    name: 'Privacy',
    component: () => import('../components/LegalPage.vue'),
  },
  // Catch-all route for undefined paths - must be at the end
  {
    path: '/:pathMatch(.*)*',
    name: 'NotFound',
    redirect: '/',
  },
];

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes,
});

// 도메인 테마: 라우트별 data-theme을 :root에 주입 (lime은 기본값 = 속성 제거)
router.afterEach((to, from) => {
  const lab = ALL_LABS.find((a) => a.route === to.path);
  const theme = lab?.theme;
  if (theme) document.documentElement.dataset.theme = theme;
  else delete document.documentElement.dataset.theme;
  resetTokenCache();

  // 프리렌더는 첫 요청만 해결한다. SPA 내부 이동 시 title/canonical을 갱신한다.
  applyPageMeta(to.path);

  // from.name이 null이면 최초 진입. 이 조건이 없으면 랜딩 PV가 통째로 누락된다.
  if (from.name == null || to.path !== from.path) {
    sendPageview(to.matched[0]?.path ?? to.path);
  }
});

export default router;

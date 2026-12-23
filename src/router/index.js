// src/router/index.js
import { createRouter, createWebHistory } from 'vue-router';
import Landing from '../components/Landing.vue';
import { ALL_LABS, AI_LAB_ENABLED } from '../lib/landingAlgorithms.js';
import { applyPalette } from '../lib/palette.js';
import { resetTokenCache } from '../lib/theme.js';
import { resetTokenCache as resetKitTokenCache } from '@allgomath/scenekit/render/theme.js';
import { setPrefetchRouter } from './prefetch.js';
import { pageEntered, startPageSwap } from '../lib/pageSwap.js';
import { sendPageview } from '../services/telemetry.js';
import { applyPageMeta } from '../composables/usePageMeta.js';
import { clearFailure, onRouteLoadError } from '../lib/pageFailure.js';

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
    path: '/dijkstra-a-star',
    name: 'DijkstraAStar',
    component: () => import('../components/DijkstraAStar.vue'),
  },
  {
    path: '/bellman-ford-floyd-warshall',
    name: 'BellmanFordFloydWarshall',
    component: () => import('../components/BellmanFordFloydWarshall.vue'),
  },
  {
    path: '/octree',
    name: 'Octree',
    component: () => import('../components/Octree.vue'),
  },
  {
    path: '/cryptography',
    name: 'Cryptography',
    component: () => import('../components/Cryptography.vue'),
  },
  {
    path: '/dynamic-programming',
    name: 'DynamicProgramming',
    component: () => import('../components/DynamicProgramming.vue'),
  },
  {
    path: '/segment-tree',
    name: 'SegmentTree',
    component: () => import('../components/SegmentTree.vue'),
  },
  {
    path: '/depth-first-search',
    name: 'DepthFirstSearch',
    component: () => import('../components/DepthFirstSearch.vue'),
  },
  {
    path: '/backtracking',
    name: 'Backtracking',
    component: () => import('../components/Backtracking.vue'),
  },
  {
    path: '/greedy',
    name: 'Greedy',
    component: () => import('../components/Greedy.vue'),
  },
  {
    path: '/kruskal-prim',
    name: 'KruskalPrim',
    component: () => import('../components/KruskalPrim.vue'),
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
      { path: '/dev/stage', name: 'StageLab', component: () => import('../components/dev/StageLab.vue') },
      { path: '/dev/gfx', name: 'GfxLab', component: () => import('../components/dev/GfxLab.vue') },
    ]
    : []),
  {
    path: '/privacy',
    name: 'Privacy',
    component: () => import('../components/LegalPage.vue'),
  },
  // 없는 경로. 맨 끝에 둔다. 호스팅(S3 웹사이트의 오류 문서)이 이 경로에 index.html 을 404 로 준다
  {
    path: '/:pathMatch(.*)*',
    name: 'NotFound',
    component: () => import('../components/NotFound.vue'),
  },
];

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes,
  // 홈은 스스로 스크롤한다. 다른 페이지는 새 화면이 들어온 뒤에 이전 위치나 맨 위로 간다
  scrollBehavior(to, from, saved) {
    if (to.path === '/' || to.path === from.path) return false;
    return pageEntered().then(() => saved || { left: 0, top: 0 });
  },
});

router.beforeResolve((to, from) => { if (from.matched.length && to.path !== from.path) startPageSwap(); });

// 실험의 강조색을 CSS 변수에 넣고, 색을 기억해 둔 캐시를 지운다
router.afterEach((to, from) => {
  if (to.path !== from.path || !from.matched.length) {
    applyPalette(ALL_LABS.find((a) => a.route === to.path)?.key);
    resetTokenCache();
    resetKitTokenCache();
  }

  // 프리렌더는 첫 요청만 해결한다. SPA 내부 이동 시 title/canonical을 갱신한다.
  applyPageMeta(to.path);

  // from.name이 null이면 최초 진입. 이 조건이 없으면 랜딩 PV가 통째로 누락된다.
  if (from.name == null || to.path !== from.path) {
    sendPageview(to.matched[0]?.path ?? to.path);
  }
});

// 라우트의 코드 파일을 받지 못하면 한 번 새로 고치고, 그래도 안 되면 실패 화면을 띄운다
router.onError((err, to) => { onRouteLoadError(err, to.fullPath); });
router.beforeEach(() => { clearFailure(); });

setPrefetchRouter(router);

export default router;

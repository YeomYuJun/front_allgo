# AllgoMath Frontend

**Site**: [https://allgomath.com](https://allgomath.com/)

수학·알고리즘 시각화 SPA. 알고리즘 페이지 23개와 AI Problem Lab(붙여 넣은 문제의 풀이를 검증하고 실행 기록을 재생)으로 이루어진다.

**Tech Stack**: Vue 3 + Vite + Vue Router + Axios, 그림은 자체 WebGL2 점 무대(`src/stage/`) | **Backend**: [AllgoMath API](https://github.com/YeomYuJun/allgomath)

UI 는 `src/components/ui/` 의 자체 컴포넌트로 만든다. UI 프레임워크는 쓰지 않는다.

---

## 페이지

| 경로 | 내용 |
| --- | --- |
| `/` | 홈(목록과 이용 방법) |
| `/fractal` | Mandelbrot / Julia / Burning Ship 탈출 시간 탐색. 브라우저에서 계산한다 |
| `/monte-carlo` | 몬테카를로 적분 |
| `/bezier` | 베지에 곡선 |
| `/cellular-automata` | 셀룰러 오토마타 |
| `/double-pendulum` | 이중 진자 |
| `/lissajous` | 리사주 곡선 |
| `/flow` | 플로우 필드 |
| `/voronoi` | 보로노이 다이어그램 |
| `/fourier` | 푸리에 급수 |
| `/fourier-transform` | 푸리에 변환 |
| `/plotter` | 곡면과 경사하강 |
| `/octree` | 옥트리 최근접 탐색 |
| `/cryptography` | 타원곡선, RSA, SHA-256 |
| `/breadth-first-search` | 미로 BFS |
| `/dijkstra-a-star` | 비용이 있는 격자의 Dijkstra 와 A* |
| `/bellman-ford-floyd-warshall` | 음수 간선이 있는 그래프의 Bellman-Ford 와 Floyd-Warshall |
| `/depth-first-search` | 미로 DFS |
| `/backtracking` | N-Queens 백트래킹 |
| `/dynamic-programming` | 격자 경로 DP |
| `/segment-tree` | 세그먼트 트리의 구간 질의와 갱신 |
| `/greedy` | 인터벌 스케줄링 |
| `/kruskal-prim` | 최소 신장 트리의 Kruskal 과 Prim |
| `/sorting` | 정렬 |
| `/ai-problem-lab` | AI Problem Lab |
| `/privacy` | 개인정보처리방침 |

Fractal 을 뺀 알고리즘 페이지의 계산은 백엔드가 한다. 프런트는 요청을 보내고 받은 결과를 그린다.

---

## 구조

```
src/
├── components/      # 페이지 컴포넌트(*.vue), ui/(공통 위젯), home/, ai/, dev/
├── layout/          # MainLayout
├── stage/           # 앱 전체가 쓰는 WebGL2 점 무대
├── composables/     # useSimulation, useAiPipeline 등
├── lib/             # 렌더용 계산과 보조 함수, gates/(AI 검증), sandbox/
├── services/        # axios 코어(api.js)와 엔드포인트 래퍼
├── router/          # Vue Router 설정
└── main.js
packages/
└── scenekit/        # AI Problem Lab 시각화 키트(@allgomath/scenekit). 계약은 packages/scenekit/README.md
```

Three.js 는 `packages/scenekit` 의 3차원 무대만 쓴다.

---

## 개발

```bash
npm install
npm run dev      # Vite 개발 서버 :5173, /api 는 http://localhost:8080 으로 프록시
npm run build    # 프로덕션 빌드
npm run preview  # 빌드 결과 확인
npm test         # vitest 1회 실행
```

API 주소는 `VITE_API_BASE_URL` 로 정한다(`.env.development`, `.env.production`).

## 배포

`main` 에 `src/**`, `public/**`, `scripts/**`, `index.html` 변경이 push 되면 GitHub Actions 가 빌드해 S3 와 CloudFront 에 올린다(`.github/workflows/`).

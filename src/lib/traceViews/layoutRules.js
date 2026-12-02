// 유형(계획의 categories 첫 값)별 배치 규칙. 같은 유형이면 선언 순서와 상관없이 같은 자리에 그린다.
// main: 넓은 왼쪽 열에 위에서부터 놓을 뷰 유형. 나머지 뷰는 오른쪽 열에 SIDE_ORDER 순서로 놓는다.
// 유형마다 main 은 주 구조 뷰 유형이다. 유형 14~25 는 가이드북 유형 문서 머리 표(requiredViews),
// 유형 1~13 은 prompts/recipes/<유형>.md 의 Views 절을 따른다.

export const CATEGORY_LAYOUT = {
  'impl-sim': { main: ['array2d', 'array1d'] },
  sorting: { main: ['array1d'] },
  'binary-search': { main: ['array1d'] },
  'parametric-search': { main: ['array1d'] },
  'two-pointers': { main: ['array1d'] },
  'sliding-window': { main: ['array1d'] },
  'prefix-sum': { main: ['array2d', 'array1d'] },
  greedy: { main: ['array1d'] },
  'dp-1d': { main: ['array1d', 'map'] },
  'dp-2d': { main: ['array2d'] },
  'dp-knapsack': { main: ['array2d', 'array1d'] },
  'dp-interval': { main: ['array2d', 'array1d'] },
  'grid-search': { main: ['array2d'] },
  'graph-traversal': { main: ['graph'] },
  'shortest-path': { main: ['graph', 'array1d', 'array2d'] },
  mst: { main: ['graph'] },
  'topo-sort': { main: ['graph', 'array1d'] },
  'union-find': { main: ['array1d', 'graph'] },
  'range-tree': { main: ['array1d', 'map', 'tree'] },
  stack: { main: ['stack', 'array1d'] },
  'queue-deque': { main: ['queue', 'array1d'] },
  heap: { main: ['heap'] },
  string: { main: ['array1d'] },
  'number-theory': { main: ['array1d', 'map', 'array2d'] },
  backtracking: { main: ['array2d', 'array1d', 'stack'] },
}

// 유형이 없거나 표에 없는 유형일 때 넓은 열에 놓는 뷰 유형(위에서부터)
export const DEFAULT_MAIN = ['array2d', 'graph', 'tree', 'heap', 'intervals']

// 오른쪽 열(또는 한 열 배치에서 main 뒤)의 순서
export const SIDE_ORDER = ['array1d', 'array2d', 'map', 'stack', 'queue', 'heap', 'intervals', 'tree', 'graph', 'scalars', 'log']

// 같은 칸을 가리키는 포인터 이름을 아래로 쌓는 순서. 왼쪽 끝 -> 가운데 -> 오른쪽 끝, 목록에 없는 이름은 그 뒤에 사전 순
export const POINTER_ORDER = ['lo', 'low', 'left', 'l', 's', 'start', 'i', 'mid', 'm', 'cur', 'p', 'k', 'j', 'e', 'end', 'r', 'right', 'high', 'hi']

function rank(list, type) {
  const i = list.indexOf(type)
  return i < 0 ? list.length : i
}

/*
 * decls 를 { main, side } 두 목록으로 나눈다. categories 는 계획의 유형 id 배열(첫 값만 쓴다).
 * 같은 뷰 유형끼리는 선언 순서를 지킨다.
 */
export function arrangeViews(decls, categories) {
  const rule = Array.isArray(categories) && CATEGORY_LAYOUT[categories[0]]
  const mainTypes = rule ? rule.main : DEFAULT_MAIN
  const indexed = decls.map((d, i) => ({ d, i }))
  const byRank = (list) => (a, b) => rank(list, a.d.type) - rank(list, b.d.type) || a.i - b.i
  const main = indexed.filter((x) => mainTypes.includes(x.d.type)).sort(byRank(mainTypes)).map((x) => x.d)
  const side = indexed.filter((x) => !mainTypes.includes(x.d.type)).sort(byRank(SIDE_ORDER)).map((x) => x.d)
  return { main, side }
}

/* 포인터 이름을 POINTER_ORDER 순서로 */
export function sortPointerNames(names) {
  return names.slice().sort((a, b) => rank(POINTER_ORDER, a) - rank(POINTER_ORDER, b) || (a < b ? -1 : a > b ? 1 : 0))
}

// 경로의 화면 파일을 미리 받아 둔다. 누른 뒤 기다리는 시간을 줄인다.
let router = null
export function setPrefetchRouter(r) { router = r }

export function prefetchRoute(path) {
  const load = router?.resolve(path).matched[0]?.components?.default
  if (typeof load === 'function') load().catch(() => {})
}

// 파라미터가 같은 순수 계산은 왕복할 이유가 없다. 최근 limit개만 들고 있는 LRU 메모.
// 값 대신 promise를 담아 동시에 들어온 같은 요청도 하나로 합치고, 실패한 것은 남기지 않는다.
export function memoizeAsync(fn, { limit = 12, key = (payload) => JSON.stringify(payload) } = {}) {
  const cache = new Map()

  return (payload, ...rest) => {
    const k = key(payload)
    if (cache.has(k)) {
      const hit = cache.get(k)
      cache.delete(k)
      cache.set(k, hit)
      return hit
    }
    const pending = fn(payload, ...rest).catch((e) => {
      cache.delete(k)
      throw e
    })
    cache.set(k, pending)
    if (cache.size > limit) cache.delete(cache.keys().next().value)
    return pending
  }
}

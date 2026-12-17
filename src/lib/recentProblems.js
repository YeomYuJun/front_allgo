// AI Problem Lab 에 보낸 문제의 목록. 이 브라우저의 localStorage 에만 두고 최근 것부터 RECENT_MAX 개를 남긴다.
// 항목: { hash, statement, samples: [{ input, output }], site, number, title, runId, done, at }

export const RECENT_KEY = 'agm-ai-recent'
export const RECENT_MAX = 10

function usable(e) {
  return !!e && typeof e.hash === 'string' && typeof e.statement === 'string' && Array.isArray(e.samples) && e.samples.length > 0
}

/* storage 를 쓸 수 없으면(사생활 보호 모드 등) 이 페이지에서만 기억한다 */
export function createRecentProblems({ key = RECENT_KEY, storage = () => window.localStorage } = {}) {
  let items = read() || []

  function read() {
    try {
      const list = JSON.parse(storage().getItem(key) || '[]')
      return Array.isArray(list) ? list.filter(usable).slice(0, RECENT_MAX) : null
    } catch { return null }
  }
  // 다른 탭이 바꿨을 수 있어 쓰기 전에 다시 읽는다. 읽지 못하면 이 페이지의 목록을 쓴다
  const latest = () => read() || items

  // 저장 한도를 넘으면 오래된 것부터 빼고 다시 쓴다
  function write() {
    for (let n = items.length; n > 0; n--) {
      try { storage().setItem(key, JSON.stringify(items.slice(0, n))); return } catch { /* 하나 줄여 다시 쓴다 */ }
    }
    try { storage().removeItem(key) } catch { /* 저장소가 없으면 남길 것도 없다 */ }
  }

  return {
    list: () => items.slice(),
    get: (hash) => items.find((e) => e.hash === hash) || null,
    /* 같은 해시의 항목은 새 값으로 바꾸고 맨 앞에 둔다. 다른 탭이 쓴 항목은 남긴다 */
    put(entry) {
      items = [{ ...entry, at: Date.now() }, ...latest().filter((e) => e.hash !== entry.hash)].slice(0, RECENT_MAX)
      write()
    },
    update(hash, patch) {
      items = latest().map((e) => (e.hash === hash ? { ...e, ...patch } : e))
      write()
    },
    remove(hash) { items = latest().filter((e) => e.hash !== hash); write() },
    clear() { items = []; write() },
  }
}

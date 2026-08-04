// 페이지뷰 비컨. 실패는 전부 무시한다. 계측이 사용자 경험을 건드리면 안 된다.
const KEY = 'agm_cid'
const ENDPOINT = '/api/telemetry/pv'

function clientId() {
  try {
    let id = localStorage.getItem(KEY)
    if (!id) {
      id = crypto.randomUUID()
      localStorage.setItem(KEY, id)
    }
    return id
  } catch {
    return null
  }
}

export function sendPageview(routePattern) {
  if (typeof navigator === 'undefined') return
  const cid = clientId()
  if (!cid) return

  // Blob 필수. 문자열로 보내면 Content-Type이 text/plain이 되어 서버가 415로 거부한다.
  const blob = new Blob([JSON.stringify({ route: routePattern, cid })], { type: 'application/json' })
  try {
    if (navigator.sendBeacon?.(ENDPOINT, blob)) return
  } catch {
    // sendBeacon 실패 시 fetch로 폴백
  }
  fetch(ENDPOINT, { method: 'POST', body: blob, keepalive: true }).catch(() => {})
}

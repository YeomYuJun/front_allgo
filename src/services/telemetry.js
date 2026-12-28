// 페이지뷰 비컨. 실패는 전부 무시한다. 계측이 사용자 경험을 건드리면 안 된다.
const KEY = 'agm_cid'
const OFF_KEY = 'agm_notrack' // 값이 '1' 인 브라우저는 비컨을 보내지 않는다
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

/* 주소의 ?agm_notrack=1 은 집계 제외 표시를 저장하고 =0 은 지운다. 그 뒤 표시가 있으면 true */
function optedOut() {
  try {
    const want = new URLSearchParams(location.search).get(OFF_KEY)
    if (want === '1') localStorage.setItem(OFF_KEY, '1')
    else if (want === '0') localStorage.removeItem(OFF_KEY)
    return localStorage.getItem(OFF_KEY) === '1'
  } catch {
    return false
  }
}

export function sendPageview(routePattern) {
  if (typeof navigator === 'undefined') return
  // 자동화 도구가 조종하는 브라우저(WebDriver)는 방문자가 아니다
  if (navigator.webdriver === true) return
  if (optedOut()) return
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

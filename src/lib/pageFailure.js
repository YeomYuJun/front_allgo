// 화면 자체를 띄우지 못한 상태. App.vue 가 이 값을 보고 라우트 화면 대신 PageFailure 를 그린다.
// kind: 'load' 는 라우트의 코드 파일을 받지 못한 것, 'render' 는 화면을 만드는 중에 예외가 난 것.
// API 응답 실패는 여기로 오지 않는다. 각 화면의 상태 줄과 MainLayout 의 알림이 맡는다.
import { reactive } from 'vue'

export const pageFailure = reactive({ kind: '' })

export function reportFailure(kind) {
  pageFailure.kind = kind
}
export function clearFailure() {
  pageFailure.kind = ''
}

const RELOAD_KEY = 'agm:reloaded-for'
// 브라우저마다 다른 동적 import 실패 문구
const CHUNK_ERROR = /dynamically imported module|Importing a module script failed|Failed to fetch|Unable to preload CSS/i

export function isChunkError(err) {
  return CHUNK_ERROR.test(String(err && err.message ? err.message : err))
}

/* 라우트 코드 파일을 받지 못했을 때. 배포로 파일 이름이 바뀐 경우가 많아 그 주소로 한 번 새로 고친다.
   같은 주소에서 이미 새로 고쳤는데도 실패하면 실패 화면을 띄운다. storage 는 테스트에서 바꿔 넣는다 */
export function onRouteLoadError(err, fullPath, { storage = sessionStorage, reload = (p) => location.assign(p) } = {}) {
  if (!isChunkError(err)) return false
  let before = null
  try { before = storage.getItem(RELOAD_KEY) } catch { before = fullPath }
  if (before !== fullPath) {
    try { storage.setItem(RELOAD_KEY, fullPath) } catch { /* 저장하지 못하면 다음 실패에서 화면을 띄운다 */ }
    reload(fullPath)
    return true
  }
  reportFailure('load')
  return true
}

/* 화면을 만드는 중(setup, render)에 난 예외인지. info 는 개발 빌드에서는 문장, 운영 빌드에서는 오류 번호가 붙은 주소다 */
export function isRenderFailure(info) {
  return /setup function|render function|#runtime-[01]$/.test(String(info))
}

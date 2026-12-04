// custom 설정(VITE_AI_CUSTOM = off | on, 기본 off). 개발 서버의 ?custom= 과 평가 하네스의 덮어쓰기가 우선한다.
// API 클라이언트도 읽으므로 구성 요소 코드와 따로 둔다.

export const CUSTOM_SETTINGS = ['off', 'on']
let override = null

/* 평가 하네스가 설정을 정한다. 모르는 값이면 덮어쓰기를 지운다 */
export function setCustomSetting(v) {
  override = CUSTOM_SETTINGS.includes(v) ? v : null
}

/* custom 설정. 명시값, 개발 서버의 주소 ?custom=, VITE_AI_CUSTOM 순. 모르는 값이면 off */
export function resolveCustom({ explicit = null, search = '', envValue = null, dev = false } = {}) {
  if (CUSTOM_SETTINGS.includes(explicit)) return explicit
  if (dev && search) {
    const q = new URLSearchParams(search).get('custom')
    if (CUSTOM_SETTINGS.includes(q)) return q
  }
  return CUSTOM_SETTINGS.includes(envValue) ? envValue : 'off'
}

/* 지금 설정이 on 인가 */
export function customEnabled() {
  return resolveCustom({
    explicit: override,
    search: typeof location !== 'undefined' ? location.search : '',
    envValue: import.meta.env.VITE_AI_CUSTOM || null,
    dev: !!import.meta.env.DEV,
  }) === 'on'
}

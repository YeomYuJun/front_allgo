/* 디자인 토큰 단일 소스(tokens.css)를 JS에서 읽는 리더.
   getComputedStyle은 토큰당 1회만 실행되고 캐시된다. CSS가 아직 없으면 fallback 사용. */

const cache = new Map()

export function tokenColor(name, fallback) {
  if (cache.has(name)) return cache.get(name)
  let value = fallback
  if (typeof window !== 'undefined' && typeof getComputedStyle === 'function') {
    const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
    if (raw) value = raw
  }
  cache.set(name, value)
  return value
}

export function resetTokenCache() { cache.clear() }

export function accent() { return tokenColor('--acc', '#b6e33a') }
export function warn() { return tokenColor('--warn', '#ffb224') }

/* 캔버스 색: 바탕(무대의 면), 격자 기본 칸, 격자 벽, 전경(밝은 글자/강조 칸) */
export function bg() { return tokenColor('--panel', '#0c1618') }
export function cell() { return tokenColor('--canvas-cell', '#1a2c30') }
export function wall() { return tokenColor('--canvas-wall', '#2f444a') }
export function fg() { return tokenColor('--fg', '#e6edea') }

/* #rrggbb 를 alpha 를 붙인 rgba 문자열로. 형식이 다르면 fallbackHex 를 쓴다 */
function hexA(hex, fallbackHex, alpha) {
  const n = /^#[0-9a-fA-F]{6}$/.test(hex) ? parseInt(hex.slice(1), 16) : fallbackHex
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`
}

/* accent의 알파 변형 rgba 문자열 (draw 루프에서 호출해도 tokenColor 캐시로 저렴) */
export function accentA(alpha) { return hexA(accent(), 0xb6e33a, alpha) }

/* 바탕색의 알파 변형 (잔상 페이드 등) */
export function bgA(alpha) { return hexA(bg(), 0x0c1618, alpha) }

/* 추적 뷰 tag 색. 키는 idle(tag 없음)과 schema.js 의 TAGS. 강조색(palette.js)과 무관 */
const ST_FALLBACK = {
  idle: 0x1a2c30, done: 0x3a5358, candidate: 0x54d0ff, active: 0xe6edea,
  compare: 0xffc857, path: 0xb6e33a, reject: 0xff7a70,
}

function hex6(n) { return `#${n.toString(16).padStart(6, '0')}` }

export function stColor(tag) {
  const key = ST_FALLBACK[tag] === undefined ? 'idle' : tag
  return tokenColor(`--st-${key}`, hex6(ST_FALLBACK[key]))
}

/* tag 색의 알파 변형 rgba 문자열 */
export function stColorA(tag, alpha) {
  const key = ST_FALLBACK[tag] === undefined ? 'idle' : tag
  return hexA(stColor(key), ST_FALLBACK[key], alpha)
}

/* 보조 글자색과 외곽선. --line-2 는 rgba 값이라 그대로 반환한다 */
export function fgDim() { return tokenColor('--fg-dim', '#b1c0bd') }
export function fgMute() { return tokenColor('--fg-mute', '#94a5a2') }
export function line2() { return tokenColor('--line-2', 'rgba(160,210,210,.24)') }

/* Three.js용 숫자 컬러 (0xRRGGBB) */
export function accentHex() {
  const hex = accent()
  return /^#[0-9a-fA-F]{6}$/.test(hex) ? parseInt(hex.slice(1), 16) : 0xb6e33a
}

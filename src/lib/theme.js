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

/* 캔버스 색: 바탕, 격자 기본 칸, 격자 벽, 전경(밝은 글자/강조 칸) */
export function bg() { return tokenColor('--bg', '#10151d') }
export function cell() { return tokenColor('--canvas-cell', '#151c27') }
export function wall() { return tokenColor('--panel-2', '#1b2431') }
export function fg() { return tokenColor('--fg', '#dce2ea') }

/* #rrggbb 를 alpha 를 붙인 rgba 문자열로. 형식이 다르면 fallbackHex 를 쓴다 */
function hexA(hex, fallbackHex, alpha) {
  const n = /^#[0-9a-fA-F]{6}$/.test(hex) ? parseInt(hex.slice(1), 16) : fallbackHex
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`
}

/* accent의 알파 변형 rgba 문자열 (draw 루프에서 호출해도 tokenColor 캐시로 저렴) */
export function accentA(alpha) { return hexA(accent(), 0xb6e33a, alpha) }

/* 바탕색의 알파 변형 (잔상 페이드 등) */
export function bgA(alpha) { return hexA(bg(), 0x10151d, alpha) }

/* Three.js용 숫자 컬러 (0xRRGGBB) */
export function accentHex() {
  const hex = accent()
  return /^#[0-9a-fA-F]{6}$/.test(hex) ? parseInt(hex.slice(1), 16) : 0xb6e33a
}

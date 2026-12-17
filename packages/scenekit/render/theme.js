// 그리기 색과 글꼴의 출처. 이름은 CSS 사용자 정의 속성(--panel, --fg, --acc, --st-<tag> 등)이다.
// 기본 출처는 문서 루트의 CSS 변수이고 값이 없으면 fallback 을 쓴다. setTokenSource 로 출처를 바꿀 수 있다.

const cache = new Map()
let source = null

function fromCss(name, fallback) {
  if (cache.has(name)) return cache.get(name)
  let value = fallback
  if (typeof window !== 'undefined' && typeof getComputedStyle === 'function') {
    const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
    if (raw) value = raw
  }
  cache.set(name, value)
  return value
}

/* 토큰 출처를 바꾼다. fn(name, fallback) -> 값. null 이면 CSS 변수를 읽는 기본 출처로 돌아간다 */
export function setTokenSource(fn) { source = typeof fn === 'function' ? fn : null; cache.clear() }

/* 기본 출처가 기억한 값을 지운다(페이지 테마가 바뀐 뒤) */
export function resetTokenCache() { cache.clear() }

export function tokenColor(name, fallback) { return source ? source(name, fallback) : fromCss(name, fallback) }

export function accent() { return tokenColor('--acc', '#b6e33a') }
/* 그림의 바탕. 무대의 면(--panel)이다 */
export function bg() { return tokenColor('--panel', '#0c1618') }
export function cell() { return tokenColor('--canvas-cell', '#1a2c30') }
export function wall() { return tokenColor('--canvas-wall', '#2f444a') }
export function fg() { return tokenColor('--fg', '#e6edea') }
export function fgDim() { return tokenColor('--fg-dim', '#b1c0bd') }
export function fgMute() { return tokenColor('--fg-mute', '#94a5a2') }
/* --line-2 는 rgba 값이라 그대로 돌려준다 */
export function line2() { return tokenColor('--line-2', 'rgba(160,210,210,.24)') }

/* #rrggbb 를 alpha 를 붙인 rgba 문자열로. 형식이 다르면 fallbackHex 를 쓴다 */
function hexA(hex, fallbackHex, alpha) {
  const n = /^#[0-9a-fA-F]{6}$/.test(hex) ? parseInt(hex.slice(1), 16) : fallbackHex
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`
}

export function bgA(alpha) { return hexA(bg(), 0x0c1618, alpha) }

// tag 색. 키는 idle(tag 없음)과 trace/schema.js 의 TAGS
const ST_FALLBACK = {
  idle: 0x1a2c30, done: 0x3a5358, candidate: 0x54d0ff, active: 0xe6edea,
  compare: 0xffc857, path: 0xb6e33a, reject: 0xff7a70,
}

function hex6(n) { return `#${n.toString(16).padStart(6, '0')}` }

export function stColor(tag) {
  const key = ST_FALLBACK[tag] === undefined ? 'idle' : tag
  return tokenColor(`--st-${key}`, hex6(ST_FALLBACK[key]))
}

export function stColorA(tag, alpha) {
  const key = ST_FALLBACK[tag] === undefined ? 'idle' : tag
  return hexA(stColor(key), ST_FALLBACK[key], alpha)
}

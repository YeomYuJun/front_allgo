// CSS 색 문자열을 수로. 3차원 무대가 장면 노드의 색 이름을 면 색으로 바꿀 때 쓴다.

import { resolveColor } from './draw.js'
import { tagStyle } from './style.js'
import { stColor, cell } from './theme.js'

const clamp01 = (v) => Math.max(0, Math.min(1, v))

function hslToRgb(h, s, l) {
  const a = s * Math.min(l, 1 - l)
  const f = (n) => { const k = (n + h / 30) % 12; return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)) }
  return [f(0), f(8), f(4)]
}

/* '#rgb', '#rrggbb', 'rgb()', 'rgba()', 'hsl()', 'hsla()' 를 [r, g, b, a](0..1)로. 모르는 형식이면 null */
export function cssRgba(s) {
  if (typeof s !== 'string') return null
  const t = s.trim()
  let m = /^#([0-9a-f]{3})$/i.exec(t)
  if (m) return [...m[1]].map((ch) => parseInt(ch + ch, 16) / 255).concat(1)
  m = /^#([0-9a-f]{6})$/i.exec(t)
  if (m) { const n = parseInt(m[1], 16); return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, 1] }
  m = /^rgba?\(([^)]+)\)$/i.exec(t)
  if (m) {
    const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number)
    if (p.length >= 3 && p.every(Number.isFinite)) return [clamp01(p[0] / 255), clamp01(p[1] / 255), clamp01(p[2] / 255), p.length > 3 ? clamp01(p[3]) : 1]
  }
  m = /^hsla?\(([^)]+)\)$/i.exec(t)
  if (m) {
    const p = m[1].split(/[\s,/]+/).filter(Boolean).map((x) => parseFloat(x))
    if (p.length >= 3 && p.every(Number.isFinite)) return [...hslToRgb(((p[0] % 360) + 360) % 360, clamp01(p[1] / 100), clamp01(p[2] / 100)), p.length > 3 ? clamp01(p[3]) : 1]
  }
  return null
}

/* 색 a(알파 포함)를 불투명한 바탕 under 위에 덮은 [r, g, b] */
function over(a, under) {
  return [0, 1, 2].map((i) => a[i] * a[3] + under[i] * (1 - a[3]))
}

const FALLBACK = [0.08, 0.11, 0.15]

/*
 * 노드의 채움 색을 불투명한 [r, g, b](sRGB, 0..1)로. 도형의 옆면 색으로 쓴다.
 * 'st:<tag>' 는 tag 모양의 채움이고 반투명이면 기본 칸 색 위에 덮은 색이다. 채움이 없으면 기본 칸 색.
 */
export function fillRgb(n) {
  const base = cssRgba(cell()) || [...FALLBACK, 1]
  const tag = typeof n.fill === 'string' && n.fill.startsWith('st:') ? n.fill.slice(3) : null
  if (tag) {
    const f = cssRgba(tagStyle(tag).fill)
    const idle = cssRgba(stColor('idle')) || base
    return f ? over(f, idle) : idle.slice(0, 3)
  }
  const c = cssRgba(resolveColor(n.fill))
  return c ? over(c, base) : base.slice(0, 3)
}

/* 노드의 선 색을 [r, g, b] 로. stroke, 없으면 fill, 그것도 없으면 fallback 색 이름 */
export function strokeRgb(n, fallback = 'muted') {
  const c = cssRgba(resolveColor(n.stroke || n.fill)) || cssRgba(resolveColor(fallback))
  return c ? c.slice(0, 3) : [0.5, 0.57, 0.64]
}

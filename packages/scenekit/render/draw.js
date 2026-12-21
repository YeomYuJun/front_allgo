// 장면 노드를 Canvas 2D 로 그린다. 색 이름은 theme.js 토큰과 style.js 의 tag 모양으로 바꾼다.
// rect/circle 의 fill 'st:<tag>' 는 style.js 의 tagStyle 채움(반투명이면 idle 칸 위에 덮음)을 따른다.
// line/arrow/path 의 size 는 선 굵기다. fill 'cell' 이고 stroke 가 없는 rect 는 글자가 있든 없든 --line-2 외곽선을 긋는다.

import { accent, bg, cell, fg, fgDim, fgMute, line2, stColor, wall } from './theme.js'
import { tagStyle, fitText, mono, sans } from './style.js'
import { flatShape } from '../scene/node.js'

const UNDERLAY_TAGS = new Set(['candidate', 'compare', 'path'])

function parseHex(s, fallback) {
  return /^#[0-9a-fA-F]{6}$/.test(s) ? parseInt(s.slice(1), 16) : fallback
}

/* 0..1 값을 기본 칸 색에서 accent 색으로 섞은 rgb 문자열 */
export function rampColor(t) {
  const a = parseHex(cell(), 0x1a2c30), b = parseHex(accent(), 0xb6e33a)
  const k = Math.max(0, Math.min(1, t))
  const ch = (shift) => Math.round(((a >> shift) & 255) * (1 - k) + ((b >> shift) & 255) * k)
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`
}

/* 묶음 번호별 색. 이웃 번호의 색상각이 53도씩 벌어진다 */
export function seriesColor(i) {
  const hue = (((75 + i * 53) % 360) + 360) % 360
  return `hsl(${hue}, 70%, 55%)`
}

/* 색 이름을 CSS 색 문자열로. 모르는 값이면 null */
export function resolveColor(c) {
  if (c === null || c === undefined) return null
  if (typeof c === 'object') {
    if ('ramp' in c) return rampColor(c.ramp)
    if ('series' in c) return seriesColor(c.series)
    return null
  }
  switch (c) {
    case 'bg': return bg()
    case 'cell': return cell()
    case 'wall': return wall()
    case 'fg': return fg()
    case 'muted': return fgMute()
    case 'accent': return accent()
    default: return c.startsWith('st:') ? stColor(c.slice(3)) : null
  }
}

function tagOfColor(c) { return typeof c === 'string' && c.startsWith('st:') ? c.slice(3) : null }

/* 도형 안 글자색. tag 가 있으면 tag 모양의 글자색, ramp 채움이면 밝기에 맞춘 색 */
export function shapeTextColor(n) {
  const tag = n.tag || tagOfColor(n.fill)
  if (tag) return tagStyle(tag).text
  if (n.fill && typeof n.fill === 'object' && 'ramp' in n.fill) return n.fill.ramp > 0.55 ? bg() : fg()
  return fgDim()
}

function family(n) { return n.font === 'sans' ? (px) => sans(px, 600) : mono }

function roundRectPath(ctx, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r || 0, w / 2, h / 2))
  ctx.beginPath()
  if (!rr) { ctx.rect(x, y, w, h); return }
  ctx.moveTo(x + rr, y)
  ctx.arcTo(x + w, y, x + w, y + h, rr)
  ctx.arcTo(x + w, y + h, x, y + h, rr)
  ctx.arcTo(x, y + h, x, y, rr)
  ctx.arcTo(x, y, x + w, y, rr)
  ctx.closePath()
}

function shapePath(ctx, n) {
  if (n.kind === 'rect') roundRectPath(ctx, n.x, n.y, n.w, n.h, n.radius)
  else { ctx.beginPath(); ctx.arc(n.cx, n.cy, n.r, 0, Math.PI * 2) }
}

function fillShape(ctx, n) {
  const tag = tagOfColor(n.fill)
  if (tag) {
    if (UNDERLAY_TAGS.has(tag)) { ctx.fillStyle = stColor('idle'); ctx.fill() }
    ctx.fillStyle = tagStyle(tag).fill
    ctx.fill()
    return
  }
  const color = resolveColor(n.fill)
  if (color) { ctx.fillStyle = color; ctx.fill() }
}

function strokeWith(ctx, color, lw, dash) {
  ctx.strokeStyle = color
  ctx.lineWidth = lw
  ctx.setLineDash(dash ? [4, 3] : [])
  ctx.stroke()
  ctx.setLineDash([])
}

function drawShape(ctx, n) {
  shapePath(ctx, n)
  fillShape(ctx, n)
  const w = n.kind === 'rect' ? Math.min(n.w, n.h) : n.r * 2
  const stroke = resolveColor(n.stroke)
  if (stroke && w >= 4) {
    const lw = w >= 12 ? 1.5 : 1
    if (n.kind === 'rect') roundRectPath(ctx, n.x + lw / 2, n.y + lw / 2, n.w - lw, n.h - lw, n.radius)
    else shapePath(ctx, n)
    strokeWith(ctx, stroke, lw, n.dash)
  } else if (n.kind === 'rect' && n.fill === 'cell' && !n.stroke && w >= 4) {
    ctx.strokeStyle = line2(); ctx.lineWidth = 1; ctx.setLineDash([])
    ctx.strokeRect(n.x + 0.5, n.y + 0.5, n.w - 1, n.h - 1)
  }
  // 이번 프레임에 값이 바뀐 도형: accent 를 옅게 덮고 외곽선을 긋는다. 전환 중(flash)에는 더 진하게 덮는다
  if (n.recent && w >= 4) {
    const base = ctx.globalAlpha
    shapePath(ctx, n)
    ctx.globalAlpha = base * (0.14 + 0.16 * (n.flash || 0))
    ctx.fillStyle = accent()
    ctx.fill()
    ctx.globalAlpha = base
    strokeWith(ctx, accent(), 2, false)
  }
  if (n.text) {
    const cx = n.kind === 'rect' ? n.x + n.w / 2 : n.cx
    const cy = n.kind === 'rect' ? n.y + n.h / 2 : n.cy
    const maxW = n.kind === 'rect' ? n.w - 4 : n.r * 1.7
    const minSide = n.kind === 'rect' ? Math.min(n.w, n.h) : n.r * 2
    // 정사각 칸(격자)은 12px 부터, 그 밖의 도형은 14px 부터 글자를 쓴다
    if (minSide >= (n.kind === 'rect' && n.font === 'mono' && n.w === n.h ? 12 : 14)) {
      const color = n.recent && !n.tag && !tagOfColor(n.fill) ? fg() : shapeTextColor(n)
      fitText(ctx, n.text, cx, cy, maxW, color, family(n), n.size ? [n.size] : [13, 12, 11])
    }
  }
}

function drawLine(ctx, n) {
  const color = resolveColor(n.stroke || n.fill) || line2()
  const lw = n.size || 2
  ctx.beginPath()
  ctx.moveTo(n.x1, n.y1); ctx.lineTo(n.x2, n.y2)
  strokeWith(ctx, color, lw, n.dash)
  if (n.kind !== 'arrow') return
  const ang = Math.atan2(n.y2 - n.y1, n.x2 - n.x1)
  const hl = Math.max(5, lw * 3)
  ctx.beginPath()
  ctx.moveTo(n.x2, n.y2)
  ctx.lineTo(n.x2 - hl * Math.cos(ang - 0.45), n.y2 - hl * Math.sin(ang - 0.45))
  ctx.lineTo(n.x2 - hl * Math.cos(ang + 0.45), n.y2 - hl * Math.sin(ang + 0.45))
  ctx.closePath()
  ctx.fillStyle = color
  ctx.fill()
}

function drawPath(ctx, n) {
  ctx.beginPath()
  n.points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
  if (n.closed) ctx.closePath()
  const fill = n.closed ? resolveColor(n.fill) : null
  if (fill) { ctx.fillStyle = fill; ctx.fill() }
  const stroke = resolveColor(n.stroke)
  if (stroke) strokeWith(ctx, stroke, n.size || 1.5, n.dash)
}

/* 글자 노드의 색. 바탕과 비슷하게 어두운 tag 색(done, idle)은 읽히는 --fg-dim 으로 바꾼다 */
function textFill(fill) {
  const tag = tagOfColor(fill)
  if (tag === 'done' || tag === 'idle') return fgDim()
  return resolveColor(fill)
}

function drawText(ctx, n) {
  const px = n.size || 12
  ctx.font = family(n)(px)
  // 이번 프레임에 값이 바뀐 글자와 바뀐 칸의 머리 글자는 accent 색
  ctx.fillStyle = n.recent ? accent() : textFill(n.fill) || fg()
  ctx.textAlign = n.align || 'left'
  ctx.textBaseline = 'middle'
  ctx.fillText(n.text, n.x, n.y)
}

/* 값이 바뀐 노드의 강조 외곽선. flash 는 전환이 붙이는 0..1 세기 */
function drawFlash(ctx, n) {
  const color = stColor(n.tag || 'active')
  ctx.globalAlpha = (n.opacity ?? 1) * n.flash
  if (n.kind === 'rect' || n.kind === 'circle') {
    shapePath(ctx, n)
    strokeWith(ctx, color, 2, false)
  } else if (n.kind === 'text') {
    ctx.font = family(n)(n.size || 12)
    ctx.fillStyle = color
    ctx.textAlign = n.align || 'left'
    ctx.textBaseline = 'middle'
    ctx.fillText(n.text, n.x, n.y)
  }
}

/* 노드 하나를 그린다. 입체(box, ball)는 rect, circle 로 그린다 */
export function drawNode(ctx, node) {
  const n = flatShape(node)
  const alpha = n.opacity ?? 1
  if (alpha <= 0) return
  ctx.save()
  ctx.globalAlpha = alpha
  if (n.kind === 'rect' || n.kind === 'circle') drawShape(ctx, n)
  else if (n.kind === 'line' || n.kind === 'arrow') drawLine(ctx, n)
  else if (n.kind === 'path') drawPath(ctx, n)
  else if (n.kind === 'text') drawText(ctx, n)
  if (n.flash > 0) drawFlash(ctx, n)
  ctx.restore()
}

/* z 오름차순(같으면 배열 순서)으로 그린 노드 배열 */
export function zOrder(nodes) {
  return nodes.map((n, i) => ({ n, i })).sort((a, b) => (a.n.z || 0) - (b.n.z || 0) || a.i - b.i).map((x) => x.n)
}

/* 평면 그리기. ghost 노드(깊이를 그리는 렌더러만 그리는 것)는 건너뛴다 */
export function drawScene(ctx, nodes) {
  for (const n of zOrder(nodes)) if (!n.ghost) drawNode(ctx, n)
}


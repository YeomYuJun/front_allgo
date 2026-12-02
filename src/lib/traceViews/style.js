// 추적 뷰 공통 그리기 도구: tag 모양, 글꼴, 값 표기, 칸 그리기, 제목 줄.
// tag 모양은 docs/12 1절 표를 따른다. 색은 theme.js 리더로만 읽는다.

import { bg, fg, fgDim, fgMute, line2, stColor, stColorA, tokenColor } from '../theme.js'

export const TITLE_H = 22
const INF = String.fromCharCode(0x221e)
const ELLIPSIS = '..'

export function mono(px) { return `${px}px ${tokenColor('--mono', "'Space Mono','Pretendard',ui-monospace,monospace")}` }
export function sans(px, weight = 400) { return `${weight} ${px}px ${tokenColor('--sans', "'Archivo','Pretendard',system-ui,sans-serif")}` }

/* tag 하나의 채움, 외곽선, 점선 여부, 글자색. tag 가 없으면 기본 상태(idle) */
export function tagStyle(tag) {
  switch (tag) {
    case 'done': return { fill: stColor('done'), stroke: null, dash: false, text: fg() }
    case 'candidate': return { fill: stColorA('candidate', 0.14), stroke: stColor('candidate'), dash: false, text: stColor('candidate') }
    case 'active': return { fill: stColor('active'), stroke: null, dash: false, text: bg() }
    case 'compare': return { fill: stColorA('compare', 0.16), stroke: stColor('compare'), dash: false, text: stColor('compare') }
    case 'path': return { fill: stColorA('path', 0.2), stroke: stColor('path'), dash: false, text: stColor('path') }
    case 'reject': return { fill: bg(), stroke: stColor('reject'), dash: true, text: stColor('reject') }
    default: return { fill: stColor('idle'), stroke: null, dash: false, text: fgDim() }
  }
}

/* 값 표기. null 은 빈 칸 */
export function fmt(v) {
  if (v === null || v === undefined) return ''
  if (typeof v === 'number') {
    if (v === Infinity) return INF
    if (v === -Infinity) return `-${INF}`
    if (Number.isInteger(v)) return String(v)
    return String(Math.round(v * 1000) / 1000)
  }
  if (Array.isArray(v)) return `[${v.map(fmt).join(',')}]`
  return String(v)
}

/* maxW 안에 들어가는 가장 큰 글자 크기(13, 12, 11)로 그리고, 11 에서도 넘치면 뒤를 자른다 */
export function fitText(ctx, text, cx, cy, maxW, color, family = mono, sizes = [13, 12, 11]) {
  if (!text || maxW < 6) return
  ctx.fillStyle = color
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  for (const px of sizes) {
    ctx.font = family(px)
    if (ctx.measureText(text).width <= maxW) { ctx.fillText(text, cx, cy); return }
  }
  let s = text
  while (s.length > 1 && ctx.measureText(s + ELLIPSIS).width > maxW) s = s.slice(0, -1)
  ctx.fillText(s.length < text.length ? s + ELLIPSIS : s, cx, cy)
}

/* 왼쪽 정렬 한 줄 글자. 폭을 넘으면 뒤를 자른다 */
export function leftText(ctx, text, x, cy, maxW, color, font) {
  if (!text) return
  ctx.font = font
  ctx.fillStyle = color
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  let s = text
  while (s.length > 1 && ctx.measureText(s).width > maxW) s = s.slice(0, -1)
  ctx.fillText(s.length < text.length ? s.slice(0, -1) + ELLIPSIS : s, x, cy)
}

function strokeShape(ctx, st, lw) {
  if (!st.stroke) return
  ctx.strokeStyle = st.stroke
  ctx.lineWidth = lw
  ctx.setLineDash(st.dash ? [4, 3] : [])
  ctx.stroke()
  ctx.setLineDash([])
}

/* 칸 하나를 tag 모양으로 그리고 가운데에 글자를 쓴다. 반투명 채움은 기본 칸 위에 덮는다.
   값과 tag 가 없는 칸은 1px --line-2 외곽선을 그어 배경과 구분한다 */
export function drawCell(ctx, x, y, w, h, tag, text) {
  const st = tagStyle(tag)
  if (tag === 'candidate' || tag === 'compare' || tag === 'path') {
    ctx.fillStyle = stColor('idle')
    ctx.fillRect(x, y, w, h)
  }
  ctx.fillStyle = st.fill
  ctx.fillRect(x, y, w, h)
  if (st.stroke && w >= 4 && h >= 4) {
    const lw = w >= 12 ? 1.5 : 1
    ctx.beginPath()
    ctx.rect(x + lw / 2, y + lw / 2, w - lw, h - lw)
    strokeShape(ctx, st, lw)
  } else if (!tag && !text && w >= 4 && h >= 4) {
    ctx.strokeStyle = line2()
    ctx.lineWidth = 1
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1)
  }
  if (text && w >= 14 && h >= 14) fitText(ctx, text, x + w / 2, y + h / 2, w - 4, st.text)
}

/* 격자의 벽 칸: 배경색 채움 + --line-2 외곽선 */
export function drawWall(ctx, x, y, w, h) {
  ctx.fillStyle = bg()
  ctx.fillRect(x, y, w, h)
  if (w >= 4 && h >= 4) {
    ctx.strokeStyle = line2()
    ctx.lineWidth = 1
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1)
  }
}

/* 원 하나를 tag 모양으로 그린다 */
export function drawNode(ctx, x, y, r, tag, text) {
  const st = tagStyle(tag)
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  if (tag === 'candidate' || tag === 'compare' || tag === 'path') { ctx.fillStyle = stColor('idle'); ctx.fill() }
  ctx.fillStyle = st.fill
  ctx.fill()
  if (st.stroke) strokeShape(ctx, st, 1.5)
  else if (!tag) { ctx.strokeStyle = line2(); ctx.lineWidth = 1; ctx.stroke() }
  if (text && r >= 8) fitText(ctx, text, x, y, r * 1.7, st.text)
}

/* 선 하나를 tag 모양으로 그린다. tag 가 없으면 --line-2 */
export function edgeStroke(ctx, tag) {
  if (!tag) { ctx.strokeStyle = line2(); ctx.lineWidth = 1.5; ctx.setLineDash([]); return }
  ctx.strokeStyle = tag === 'done' ? fgMute() : stColor(tag)
  ctx.lineWidth = tag === 'path' || tag === 'active' ? 2.5 : 2
  ctx.setLineDash(tag === 'reject' ? [4, 3] : [])
}

/* 뷰 제목 줄을 그리고 남은 내용 영역을 돌려준다 */
export function titleBox(ctx, box, decl) {
  leftText(ctx, decl.title || decl.id, box.x, box.y + TITLE_H / 2, box.w, fgDim(), sans(12, 600))
  return { x: box.x, y: box.y + TITLE_H, w: box.w, h: Math.max(0, box.h - TITLE_H) }
}

/* 넘친 원소 수 표시 */
export function moreText(ctx, n, x, cy) {
  if (n > 0) leftText(ctx, `+${n}`, x, cy, 60, fgMute(), mono(11))
}

export { fg, fgDim, fgMute, line2, stColor, bg }

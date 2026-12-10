// 화면 공간 글자층: 3차원 무대 위에 겹친 2차원 캔버스에 글자를 정면으로, 픽셀에 맞춰 그린다.
// 기준점 투영과 겹침 제거는 labels.js 의 순수 함수가 하고, 이 파일은 글자 크기 재기와 그리기만 한다.

import * as THREE from 'three'
import { project, placeLabels } from './labels.js'

const DEFAULT_FONT = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'
// 가려진 글자의 불투명도
const OCCLUDED_ALPHA = 0.28

/* 카메라의 투영 행렬 x 시점 행렬(열 우선 16개 수) */
export function viewProjection(camera, out = new THREE.Matrix4()) {
  camera.updateMatrixWorld()
  return out.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).elements
}

/*
 * host: 무대 캔버스를 감싼 요소(글자 캔버스를 그 위에 겹친다). opts: { font(글꼴 이름), color, halo(글자 둘레 색) }
 * 반환 { canvas, draw(items, frame), clear(), dispose() }
 * items: [{ id, at: [x, y, z], text, size(px), weight, color, halo, alpha(0..1), priority, anchor('center' | 'above' | 'below'), dy, align('center' | 'left' | 'right') }]
 * frame: { matrix(viewProjection 결과), W, H, dpr, occluded(item) -> boolean, fade(0..1, 전체 글자 불투명도) }
 */
export function createLabelLayer(host, opts = {}) {
  const canvas = document.createElement('canvas')
  canvas.className = 'gfx-labels'
  Object.assign(canvas.style, { position: 'absolute', left: '0', top: '0', width: '100%', height: '100%', pointerEvents: 'none' })
  host.appendChild(canvas)
  const ctx = canvas.getContext('2d')
  const family = opts.font || DEFAULT_FONT
  const widths = new Map()

  function fontOf(it) { return `${it.weight || 500} ${it.size || 12}px ${family}` }

  function measure(it) {
    const font = fontOf(it)
    const key = font + '|' + it.text
    let w = widths.get(key)
    if (w === undefined) {
      ctx.font = font
      w = ctx.measureText(it.text).width
      if (widths.size > 4000) widths.clear()
      widths.set(key, w)
    }
    return w
  }

  function resize(W, H, dpr) {
    const w = Math.max(1, Math.round(W * dpr)), h = Math.max(1, Math.round(H * dpr))
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h }
  }

  function clear() { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height) }

  /* 글자를 투영하고 겹치지 않는 것만 그린다. 반환: 그린 글자(box 포함) */
  function draw(items, { matrix, W, H, dpr = 1, occluded = null, fade = 1 }) {
    resize(W, H, dpr)
    clear()
    if (!items.length || fade <= 0.01) return []
    const shown = []
    for (const it of items) {
      if (!it.text) continue
      const p = project(it.at, matrix, W, H)
      const size = it.size || 12
      shown.push({ ...it, x: p.x, y: p.y, depth: p.depth, inside: p.inside, w: measure(it) + 4, h: size + 2 })
    }
    const placed = placeLabels(shown, { W, H })
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.lineJoin = 'round'
    for (const it of placed) {
      const hidden = occluded ? occluded(it) : false
      ctx.globalAlpha = fade * (it.alpha ?? 1) * (hidden ? OCCLUDED_ALPHA : 1)
      ctx.font = fontOf(it)
      // 글자를 장치 픽셀에 맞춘다
      const x = Math.round(it.box.cx * dpr) / dpr, y = Math.round(it.box.cy * dpr) / dpr
      ctx.lineWidth = 3
      ctx.strokeStyle = it.halo || opts.halo || 'rgba(10, 13, 18, 0.9)'
      ctx.strokeText(it.text, x, y)
      ctx.fillStyle = it.color || opts.color || '#e6ebf2'
      ctx.fillText(it.text, x, y)
    }
    ctx.globalAlpha = 1
    return placed
  }

  return {
    canvas, draw, clear,
    dispose() { widths.clear(); if (canvas.parentElement) canvas.parentElement.removeChild(canvas) },
  }
}

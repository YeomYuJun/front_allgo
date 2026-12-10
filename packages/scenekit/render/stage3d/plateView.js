// 판 하나의 three 객체: 판 그림을 붙인 판, 떠오른 면, 옆면, 선을 한 그룹에 담는다.
// 판 그림은 2차원 캔버스에 그려 텍스처로 붙인다. 판의 자리와 불투명도는 부르는 쪽이 setPose 로 준다.

import * as THREE from 'three'
import { LineSegments2 } from 'three/addons/lines/webgpu/LineSegments2.js'
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js'
import { drawNode, zOrder } from '../draw.js'
import { partition, buildTops, buildWalls, buildLines } from './plateGeometry.js'
import { SLAB_PX } from './look.js'

// 판 그림의 해상도 배수와 텍스처 한 변의 상한
const PIXEL_RATIO = 2
const TEX_MAX = 4096
// 판 그림의 글자를 같은 색 외곽선으로 굵게 하는 폭(px). 화면에서 작게 보이는 글자의 획이 흐려지지 않게 한다
const TEXT_BOLD = 0.7

/* ctx 의 fillText 가 같은 색 외곽선을 한 번 더 그리게 한다 */
function boldText(ctx) {
  const fill = ctx.fillText.bind(ctx)
  ctx.fillText = (text, x, y, maxWidth) => {
    fill(text, x, y, maxWidth)
    ctx.save()
    ctx.strokeStyle = ctx.fillStyle
    ctx.lineWidth = TEXT_BOLD
    ctx.lineJoin = 'round'
    ctx.setLineDash([])
    if (maxWidth === undefined) ctx.strokeText(text, x, y)
    else ctx.strokeText(text, x, y, maxWidth)
    ctx.restore()
  }
  return ctx
}

/* sRGB 색 목록(r, g, b 반복)을 선형 색으로 바꾼다 */
function srgb(list) {
  const c = new THREE.Color()
  const out = new Float32Array(list.length)
  for (let i = 0; i < list.length; i += 3) {
    c.setRGB(list[i], list[i + 1], list[i + 2], THREE.SRGBColorSpace)
    out[i] = c.r; out[i + 1] = c.g; out[i + 2] = c.b
  }
  return out
}

function canvasTexture(canvas) {
  const t = new THREE.CanvasTexture(canvas)
  t.colorSpace = THREE.SRGBColorSpace
  t.generateMipmaps = true
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.magFilter = THREE.LinearFilter
  return t
}

/* 그림 한 장: 논리 크기 w x h 의 캔버스와 텍스처 */
function createSurface(w, h, aniso) {
  const pr = Math.max(1, Math.min(PIXEL_RATIO, TEX_MAX / Math.max(w, h)))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(w * pr))
  canvas.height = Math.max(1, Math.round(h * pr))
  const ctx = boldText(canvas.getContext('2d'))
  const texture = canvasTexture(canvas)
  texture.anisotropy = aniso
  return { canvas, ctx, texture, pr, w, h }
}

function meshGeometry(d, withColor) {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(d.position, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(d.normal, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(d.uv, 2))
  if (d.flash) g.setAttribute('flash', new THREE.Float32BufferAttribute(d.flash, 1))
  if (withColor) g.setAttribute('color', new THREE.BufferAttribute(srgb(d.color), 3))
  g.setIndex(d.index)
  for (const gr of d.groups || []) g.addGroup(gr.start, gr.count, gr.materialIndex)
  return g
}

/* 선분 색(sRGB)을 선형 색으로 바꾸고 점마다 밝기 배수를 곱한다 */
function lineColors(d) {
  const c = srgb(d.color)
  for (let i = 0; i < c.length; i++) c[i] *= d.glow ? d.glow[Math.floor(i / 3)] : 1
  return Array.from(c)
}

/*
 * ctx: { stage(createStage 결과), look(createLook 결과), unit(장면 1px 의 세계 길이) }
 * 판: { id, line, sheet, face, box(판 그림이 덮는 장면 px 범위 { x, y, w, h }) }
 * 메시의 userData.view 는 이 판 보기, userData.part 는 'base' | 'top' | 'walls' | 'lines' 다.
 * 떠오른 면은 메시 둘이다: 상자 윗면(top, 그림자를 드리운다)과 글자, 원의 평면 사각형(labels, part 는 'top').
 */
export function createPlateView(ctx, { id, line, sheet, face, box }) {
  const { stage, look, unit } = ctx
  const aniso = Math.min(8, stage.maxAnisotropy())
  const surface = createSurface(box.w, box.h, aniso)
  let topSurface = null
  const group = new THREE.Group()
  const meshes = { base: null, top: null, labels: null, walls: null, lines: null }
  const lineRes = new THREE.Vector2(1, 1)
  let order = 0
  let opacity = 1
  let poseKey = ''

  const view = {
    id, line, sheet, face, box, group,
    nodes: [],
    tops: [],
    update,
    setPose,
    setRenderOrder,
    meshes: () => [meshes.walls, meshes.top, meshes.labels, meshes.base].filter(Boolean),
    setLineResolution,
    dispose,
  }

  meshes.base = new THREE.Mesh(new THREE.PlaneGeometry(box.w * unit, box.h * unit), look.plateMaterial(surface.texture))
  meshes.base.userData.view = view
  meshes.base.userData.part = 'base'
  meshes.base.receiveShadow = true
  meshes.base.userData.ink = true
  group.add(meshes.base)
  // 판의 두께: 윗면이 판 그림과 같은 자리에 오는 상자. 포인터 판정에는 쓰지 않는다
  const slabT = SLAB_PX * unit
  const slab = new THREE.Mesh(new THREE.BoxGeometry(box.w * unit, box.h * unit, slabT), look.slabMaterial())
  slab.position.z = -slabT / 2
  slab.castShadow = true
  slab.receiveShadow = true
  slab.userData.caster = true
  group.add(slab)
  group.userData.plate = true
  stage.scene.add(group)

  function paint(s, nodes, backdrop) {
    const { ctx: g, pr, w, h } = s
    g.setTransform(pr, 0, 0, pr, 0, 0)
    g.clearRect(0, 0, w, h)
    if (backdrop) look.paintBackdrop(g, w, h, view.sheet !== null)
    g.translate(-view.box.x, -view.box.y)
    for (const n of zOrder(nodes)) drawNode(g, n)
    s.texture.needsUpdate = true
  }

  function applyOrder() {
    const { base, walls, lines, top, labels } = meshes
    base.renderOrder = order
    if (walls) walls.renderOrder = order + 1
    if (lines) lines.renderOrder = order + 2
    if (top) top.renderOrder = order + 3
    if (labels) labels.renderOrder = order + 3
  }

  /* 칸 하나의 메시를 새 도형으로 바꾼다. 재질은 다시 쓴다. ok 가 아니면 메시를 지운다 */
  function setMesh(slot, make, data, ok) {
    const old = meshes[slot]
    if (old) { group.remove(old); old.geometry.dispose(); if (!ok) { for (const m of Array.isArray(old.material) ? old.material : [old.material]) m.dispose(); meshes[slot] = null } }
    if (!ok) return null
    const mesh = make(old ? old.material : null, data)
    mesh.userData.view = view
    mesh.userData.part = slot === 'labels' ? 'top' : slot
    mesh.userData.ink = true
    look.fade([mesh], opacity)
    group.add(mesh)
    meshes[slot] = mesh
    applyOrder()
    return mesh
  }

  /* 판 그림과 떠오른 도형을 nodes 로 다시 만든다. depth 는 높이 배수 */
  function update(nodes, depth) {
    const { floor, tops, lines } = partition(nodes)
    const b = view.box
    paint(surface, floor, true)
    view.nodes = nodes
    view.tops = tops
    const flat = depth <= 0.001

    const topData = tops.length ? buildTops(tops, b, unit, depth) : null
    if (topData && topData.order.length) {
      if (!topSurface) topSurface = createSurface(b.w, b.h, surface.texture.anisotropy)
      paint(topSurface, topData.order, false)
    }
    setMesh('top', (mat, d) => {
      const mesh = new THREE.Mesh(meshGeometry(d, false), mat || look.capMaterials(topSurface.texture))
      mesh.castShadow = true
      mesh.receiveShadow = true
      mesh.userData.caster = true
      return mesh
    }, topData && topData.caps, !!(topData && topData.caps.index.length))
    setMesh('labels', (mat, d) => {
      const mesh = new THREE.Mesh(meshGeometry(d, false), mat || look.labelMaterial(topSurface.texture))
      mesh.receiveShadow = true
      return mesh
    }, topData && topData.labels, !!(topData && topData.labels.index.length))

    const wallData = !flat && tops.length ? buildWalls(tops, b, unit, depth) : null
    setMesh('walls', (mat, d) => {
      const mesh = new THREE.Mesh(meshGeometry(d, true), mat || look.wallMaterials())
      mesh.castShadow = true
      mesh.receiveShadow = true
      mesh.userData.caster = true
      return mesh
    }, wallData, !!(wallData && wallData.index.length))

    const lineData = lines.length || tops.length ? buildLines(lines, flat ? [] : tops, b, unit, depth) : null
    setMesh('lines', (mat, d) => {
      const g = new LineSegmentsGeometry()
      g.setPositions(d.position)
      g.setColors(lineColors(d))
      const m = mat || look.lineMaterial()
      if (m.resolution) m.resolution.copy(lineRes)
      return new LineSegments2(g, m)
    }, lineData, !!(lineData && lineData.position.length))
    look.fade([meshes.top, meshes.labels, meshes.walls], opacity)
    look.touch()
  }

  /*
   * x, y: 판 가운데의 세계 좌표. offset: 판의 법선 방향 벌림(선 판은 z, 누운 판은 y).
   * up 이면 판을 x 축으로 돌려 바닥에 눕힌다. lay(0..1)를 주면 up 대신 그 비율만큼 눕힌다(0 은 선 판)
   */
  function setPose({ x, y, offset = 0, opacity: op = 1, up = false, lay }) {
    const a = (typeof lay === 'number' ? lay : up ? 1 : 0) * (Math.PI / 2)
    group.rotation.x = -a
    group.position.x = x
    group.position.y = y + offset * Math.sin(a)
    group.position.z = offset * Math.cos(a)
    opacity = op
    look.fade([...Object.values(meshes), slab], op)
    group.visible = op > 0.01
    const key = `${x},${y},${offset},${op},${up},${lay}`
    if (key !== poseKey) { poseKey = key; look.touch() }
  }

  function setRenderOrder(n) { order = n; applyOrder() }

  function setLineResolution(w, h) {
    lineRes.set(w, h)
    if (meshes.lines && meshes.lines.material.resolution) meshes.lines.material.resolution.copy(lineRes)
  }

  function dispose() {
    stage.scene.remove(group)
    for (const m of [...Object.values(meshes), slab]) {
      if (!m) continue
      m.geometry.dispose()
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) mat.dispose()
    }
    look.touch()
    surface.texture.dispose()
    if (topSurface) topSurface.texture.dispose()
  }

  return view
}

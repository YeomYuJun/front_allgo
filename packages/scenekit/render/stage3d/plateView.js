// 판 하나의 three 객체: 판 그림을 붙인 판, 떠오른 면, 옆면, 선을 한 그룹에 담는다.
// 판 그림은 2차원 캔버스에 그려 텍스처로 붙인다. 판의 자리와 불투명도는 부르는 쪽이 setPose 로 준다.

import * as THREE from 'three'
import { drawNode, zOrder } from '../draw.js'
import { partition, buildTops, buildWalls, buildLines } from './plateGeometry.js'
import { createDynamicGeometry } from '../../gfx/solids.js'
import { createLines } from '../../gfx/lines.js'
import { createSurface, canvasPicture } from '../../gfx/surfaces.js'
import { SLAB_PX } from './look.js'

// 판 그림의 해상도 배수와 글자를 굵게 하는 외곽선 폭(px)
const PIXEL_RATIO = 2
const TEXT_BOLD = 0.7

// 판 그림의 flash 를 이 단계 수로 끊어 서명에 넣는다(flash 가 줄어드는 동안 프레임마다 다시 그리지 않게)
const FLASH_STEPS = 4

/*
 * 판 그림이 바뀌었는지 가리는 값. 2차원 그림에 쓰이는 필드만 섞는다: 높이(lift, lift1, lift2, lifts)는 그림에 쓰이지 않아 뺀다.
 * extra 는 판 자리와 바탕 여부처럼 노드 밖에서 그림을 바꾸는 값이다
 */
function paintKey(nodes, extra) {
  let h = 2166136261
  const mix = (v) => { h ^= v; h = Math.imul(h, 16777619) }
  const str = (t) => { for (let i = 0; i < t.length; i++) mix(t.charCodeAt(i)) }
  const num = (v) => mix(Math.round((v || 0) * 16))
  str(extra)
  for (const n of nodes) {
    str(n.key); str(n.kind)
    num(n.x); num(n.y); num(n.w); num(n.h); num(n.cx); num(n.cy); num(n.r); num(n.x1); num(n.y1); num(n.x2); num(n.y2)
    num(n.opacity ?? 1); num(n.size); num(n.radius); num(n.z); mix(Math.round((n.flash || 0) * FLASH_STEPS))
    if (n.text) str(n.text)
    if (n.tag) str(n.tag)
    if (typeof n.fill === 'string') str(n.fill)
    else if (n.fill && typeof n.fill === 'object') num(n.fill.ramp ?? n.fill.series)
    if (typeof n.stroke === 'string') str(n.stroke)
    if (n.font) str(n.font)
    if (n.align) str(n.align)
    mix(n.recent ? 1 : 0); mix(n.dash ? 2 : 0); mix(n.closed ? 4 : 0)
    if (n.points) for (const [x, y] of n.points) { num(x); num(y) }
  }
  return h >>> 0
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
  const picture = (w, h) => canvasPicture(w, h, { pixelRatio: PIXEL_RATIO, anisotropy: aniso, bold: TEXT_BOLD })
  const surface = picture(box.w, box.h)
  let topSurface = null
  // 판: 판 그림을 붙인 면(base)과 두께(slab). slab 은 포인터 판정에 쓰지 않는다
  const plate = createSurface({
    width: box.w * unit, height: box.h * unit, thickness: SLAB_PX * unit,
    faceMaterial: look.plateMaterial(surface.texture), slabMaterial: look.slabMaterial(), fade: look.fadeOptions(),
  })
  const group = plate.group
  const meshes = { base: plate.face, top: null, labels: null, walls: null, lines: null }
  // 떠오른 도형 칸마다 바꿔 쓰는 도형({ geometry, set(d), dispose() })
  const geos = { top: null, labels: null, walls: null, lines: null }
  const lineRes = new THREE.Vector2(1, 1)
  let order = 0
  let opacity = 1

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

  meshes.base.userData.view = view
  meshes.base.userData.part = 'base'
  group.userData.plate = true
  stage.scene.add(group)

  /* 그림 s 에 nodes 를 다시 그린다. 그림에 쓰이는 값이 지난번과 같으면 그리지도 올리지도 않는다 */
  function paint(s, nodes, backdrop) {
    const key = paintKey(nodes, `${view.box.x},${view.box.y},${backdrop ? 1 : 0},${view.sheet}`)
    if (s.key === key) return
    s.key = key
    s.draw((g, w, h) => {
      if (backdrop) look.paintBackdrop(g, w, h, view.sheet !== null)
      g.translate(-view.box.x, -view.box.y)
      for (const n of zOrder(nodes)) drawNode(g, n)
    })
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
  /*
   * 떠오른 도형 칸 하나의 도형을 data 로 고친다. 메시와 재질은 처음 한 번 만들고 그 뒤에는 도형 버퍼만 바꾼다.
   * ok 가 아니면 메시를 지우지 않고 그릴 범위를 0 으로 둔다(다시 나타날 때 렌더러가 셰이더를 새로 만들지 않게 한다)
   */
  function setMesh(slot, make, data, ok) {
    const old = meshes[slot]
    if (!ok) {
      if (old) geos[slot].clear()
      return old
    }
    if (old) {
      if (geos[slot].set(data)) old.geometry = geos[slot].geometry
      return old
    }
    const { mesh, geo } = make(data)
    geos[slot] = geo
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
      if (!topSurface) topSurface = picture(b.w, b.h)
      paint(topSurface, topData.order, false)
    }
    setMesh('top', (d) => {
      const geo = createDynamicGeometry({ position: 3, normal: 3, uv: 2, flash: 1 })
      geo.set(d)
      const mesh = new THREE.Mesh(geo.geometry, look.capMaterials(topSurface.texture))
      mesh.castShadow = true
      mesh.receiveShadow = true
      mesh.userData.caster = true
      return { mesh, geo }
    }, topData && topData.caps, !!(topData && topData.caps.index.length))
    setMesh('labels', (d) => {
      const geo = createDynamicGeometry({ position: 3, normal: 3, uv: 2 })
      geo.set(d)
      const mesh = new THREE.Mesh(geo.geometry, look.labelMaterial(topSurface.texture))
      mesh.receiveShadow = true
      return { mesh, geo }
    }, topData && topData.labels, !!(topData && topData.labels.index.length))

    const wallData = !flat && tops.length ? buildWalls(tops, b, unit, depth) : null
    setMesh('walls', (d) => {
      const geo = createDynamicGeometry({ position: 3, normal: 3, uv: 2, flash: 1, color: 3 })
      geo.set(d)
      const mesh = new THREE.Mesh(geo.geometry, look.wallMaterials())
      mesh.castShadow = true
      mesh.receiveShadow = true
      mesh.userData.caster = true
      return { mesh, geo }
    }, wallData, !!(wallData && wallData.index.length))

    const lineData = lines.length || tops.length ? buildLines(lines, flat ? [] : tops, b, unit, depth) : null
    setMesh('lines', (d) => {
      const m = look.lineMaterial()
      if (m.resolution) m.resolution.copy(lineRes)
      const lines = createLines(m)
      lines.set(d)
      // 선 묶음은 도형을 스스로 바꿔 끼우므로 메시의 geometry 를 바꿀 일이 없다
      return { mesh: lines.object, geo: { get geometry() { return lines.object.geometry }, set(x) { lines.set(x); return false }, clear: () => lines.set({ position: [], color: [], glow: [] }), dispose: () => lines.dispose() } }
    }, lineData, !!(lineData && lineData.position.length))
    look.fade([meshes.top, meshes.labels, meshes.walls], opacity)
    look.touch()
  }

  /*
   * x, y: 판 가운데의 세계 좌표. offset: 판의 법선 방향 벌림(선 판은 z, 누운 판은 y).
   * up 이면 판을 x 축으로 돌려 바닥에 눕힌다. lay(0..1)를 주면 up 대신 그 비율만큼 눕힌다(0 은 선 판)
   */
  function setPose({ x, y, offset = 0, opacity: op = 1, up = false, lay }) {
    opacity = op
    const moved = plate.setPose({ x, y, offset, up, lay, opacity: op })
    look.fade([meshes.top, meshes.labels, meshes.walls, meshes.lines], op)
    if (moved) look.touch()
  }

  function setRenderOrder(n) { order = n; applyOrder() }

  function setLineResolution(w, h) {
    lineRes.set(w, h)
    if (meshes.lines && meshes.lines.material.resolution) meshes.lines.material.resolution.copy(lineRes)
  }

  function dispose() {
    for (const m of [meshes.top, meshes.labels, meshes.walls, meshes.lines]) {
      if (!m) continue
      m.geometry.dispose()
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) mat.dispose()
    }
    plate.dispose()
    look.touch()
    surface.dispose()
    if (topSurface) topSurface.dispose()
  }

  return view
}

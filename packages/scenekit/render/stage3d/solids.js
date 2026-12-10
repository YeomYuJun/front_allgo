// 판에 속하지 않는 입체: 장면 노드 box, ball 과 간선 위를 가는 점을 three 객체로 만든다.
// 입체 묶음은 그 노드가 속한 판 보기의 group 아래에 붙어 판의 자세를 따른다. 좌표는 plateGeometry.js 의 판 좌표와 같다.
// 입체에 붙는 글자, billboard 글자, 판에서 떠 있는 글자는 그리지 않고 글자 목록(labels)으로 내놓는다. 무대가 화면 공간 글자층에 그린다.

import * as THREE from 'three'
import { MeshMatcapNodeMaterial, MeshBasicNodeMaterial, LineBasicNodeMaterial } from 'three/webgpu'
import { SOLID_KINDS } from '../../scene/node.js'
import { splitPlates, liftOf, lineOfKey } from '../../scene/depth.js'
import { fillRgb, strokeRgb } from '../color.js'
import { signature } from './plateGeometry.js'
import { createPicker } from '../../gfx/pick.js'

// 입체 색의 밝기 하한. 어두운 칸 색의 입체가 바탕에 묻히지 않게 한다
const TINT_FLOOR = 0.22
// 공과 상자에 붙는 글자의 크기(px)
const LABEL_PX = 13
// 포인터로 가리킬 수 있는 판의 불투명도 하한(stageRenderer 와 같은 값)
const PICK_OPACITY = 0.35

/*
 * 입체 재질(노드 재질). 광원 없이 명암이 보이도록 matcap 을 쓴다.
 * look.js 로 옮길 수 있게 재질 생성을 이 함수 하나에 모았다.
 */
export function solidLook() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 256
  const g = canvas.getContext('2d')
  const grad = g.createRadialGradient(98, 82, 6, 128, 128, 128)
  grad.addColorStop(0, '#ffffff')
  grad.addColorStop(0.42, '#c4c8ce')
  grad.addColorStop(0.85, '#5d636c')
  grad.addColorStop(1, '#3a3f47')
  g.fillStyle = grad
  g.fillRect(0, 0, 256, 256)
  const matcap = new THREE.CanvasTexture(canvas)
  matcap.colorSpace = THREE.SRGBColorSpace
  const tint = (m, rgb) => { m.color.setRGB(...rgb.map((v) => TINT_FLOOR + (1 - TINT_FLOOR) * v), THREE.SRGBColorSpace); return m }
  return {
    /* 공과 상자의 면. rgb 는 sRGB 0..1 */
    solid(rgb) { return tint(new MeshMatcapNodeMaterial({ matcap }), rgb) },
    /* 공에서 판까지 내린 기둥 */
    stem() { return new LineBasicNodeMaterial({ color: 0x8a96a3, transparent: true, opacity: 0.55, depthWrite: false }) },
    /* 판 위의 발자국(공이 놓인 자리) */
    foot() { return new MeshBasicNodeMaterial({ color: 0x000000, transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide }) },
    /* 간선 위를 가는 점 */
    runner() { return new MeshBasicNodeMaterial({ color: 0xffffff }) },
    dispose() { matcap.dispose() },
  }
}

/* 무대가 판 대신 입체 묶음으로 그리는 노드: box, ball, billboard 글자 */
export function isSolidNode(n) {
  return !!SOLID_KINDS[n.kind] || (n.kind === 'text' && n.billboard === true)
}

/*
 * 판에서 떠 있지만 떠오른 칸 위에 있지 않은 글자(축 눈금 등). 화면 공간 글자로 보낸다.
 * 같은 줄, 같은 sheet 에서 글자 자리를 덮는 떠오른 rect, box 가 글자 높이 가까이(1px 안)까지 올라와 있으면 그 칸의 글자로 보고 뺀다
 */
export function airTexts(nodes) {
  const out = new Set()
  const raised = nodes.filter((n) => (n.kind === 'rect' || n.kind === 'box') && (n.lift || 0) > 0)
  for (const n of nodes) {
    if (n.kind !== 'text' || n.billboard || !n.text || !(liftOf(n) > 0)) continue
    const line = lineOfKey(n.key)
    const on = raised.some((r) => lineOfKey(r.key) === line && r.sheet === n.sheet && (r.lift || 0) >= liftOf(n) - 1
      && n.x >= r.x - 2 && n.x <= r.x + r.w + 2 && n.y >= r.y - 2 && n.y <= r.y + r.h + 2)
    if (!on) out.add(n)
  }
  return out
}

/*
 * 판 하나의 입체 노드를 판 좌표의 도형 명세로 바꾼다. box 는 판 그림이 덮는 장면 px 범위, depth 는 높이 배수.
 * 반환: [{ node, kind, center: [x, y, z], size: ball 은 [r], box 는 [w, h, d], text 는 [글자 px], rgb, text, opacity, align }]
 * text 는 billboard 글자와 take 가 air 로 표시한 글자다. center 는 2차원 그리기의 글자 기준점(가로는 align, 세로는 가운데)이고 rgb 는 글자 색이다.
 */
export function solidSpecs(nodes, box, unit, depth) {
  const out = []
  for (const n of nodes) {
    if ((!isSolidNode(n) && !(n.kind === 'text' && n.air)) || (n.opacity ?? 1) <= 0) continue
    const lift = (n.lift || 0) * unit * depth
    const px = (x) => (x - box.x - box.w / 2) * unit
    const py = (y) => (box.y + box.h / 2 - y) * unit
    if (n.kind === 'text') {
      if (!n.text) continue
      out.push({ node: n, kind: 'text', rgb: strokeRgb(n, 'fg'), text: n.text, opacity: n.opacity ?? 1, center: [px(n.x), py(n.y), lift], size: [n.size || 12], align: n.align || 'left' })
      continue
    }
    const base = { node: n, kind: n.kind, rgb: fillRgb(n), text: typeof n.text === 'string' ? n.text : '', opacity: n.opacity ?? 1 }
    if (n.kind === 'ball') out.push({ ...base, center: [px(n.cx), py(n.cy), lift], size: [n.r * unit] })
    else {
      const d = Math.max(1e-4, (n.d || 0) * unit * depth)
      out.push({ ...base, center: [px(n.x + n.w / 2), py(n.y + n.h / 2), lift + d / 2], size: [n.w * unit, n.h * unit, d] })
    }
  }
  return out
}

/* 판 항목의 지금 불투명도. 스프링 상태(op.x)나 수(opacity)로 들어온다 */
function plateOpacity(e) {
  const v = e.op ? e.op.x : e.opacity
  return Math.max(0, Math.min(1, typeof v === 'number' ? v : 1))
}

/* 간선 a -> b(판 좌표 [x, y, z]) 위에서 진행도 t(0..1)의 점 */
export function pointOnEdge(a, b, t) {
  const k = Math.max(0, Math.min(1, t))
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]
}

const css = (rgb) => `rgb(${rgb.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255)).join(', ')})`

/*
 * 글자 하나의 색과 둘레 색. 공·상자 위 글자(on 이 입체 색)는 밝은 면에 어두운 글자, 어두운 면에 밝은 글자다.
 * 떠 있는 글자(on 이 없음)는 rgb 가 글자 색이고 둘레는 어둡다. 반환 { color, halo }
 */
export function labelInk(rgb, on = null) {
  if (!on) return { color: css(rgb), halo: 'rgba(16, 21, 28, 0.85)' }
  const lum = 0.2126 * on[0] + 0.7152 * on[1] + 0.0722 * on[2]
  return lum > 0.55 ? { color: '#10151c', halo: 'rgba(244, 246, 248, 0.85)' } : { color: '#f4f6f8', halo: 'rgba(16, 21, 28, 0.85)' }
}

/*
 * 무대의 입체 묶음.
 * take(nodes): 입체 노드와 화면 공간으로 보낼 글자(billboard, 떠 있는 글자)를 떼어 두고 나머지를 돌려준다(없으면 받은 배열 그대로).
 * sync(ctx, views, depth): 떼어 둔 입체를 판 보기(views: 판 id -> { view, op: { x } } 또는 { view, opacity })마다 만들거나 고친다.
 * pick(stage, x, y): 캔버스 좌표에 보이는 가장 앞의 입체 { node }. 없으면 null.
 * labels(): 화면 공간에 그릴 글자 [{ id, group, local: [x, y, z], text, size, weight, align, color, halo, role, self, radius, opacity }].
 *   local 은 판 group 좌표, role 은 'value'(입체 위 값, 떠 있는 값) 또는 'name'(billboard 글자), self 는 그 글자가 붙은 입체 메시다.
 * meshes(): 가려짐 판정에 쓸 입체 메시.
 */
export function createSolids() {
  let look = null
  let lastIn = null, lastOut = null, taken = []
  let split = new Map(), splitFor = null
  // 판 id -> { view, group, sig, opacity, items: [{ mesh, materials, textures, geometries }], labels }
  const groups = new Map()
  const sphere = new THREE.SphereGeometry(1, 28, 18)
  const cube = new THREE.BoxGeometry(1, 1, 1)
  const disc = new THREE.CircleGeometry(1, 28)
  const picker = createPicker()

  function take(nodes) {
    if (nodes === lastIn) return lastOut
    lastIn = nodes
    const air = airTexts(nodes)
    const solid = [], rest = []
    for (const n of nodes) {
      if (isSolidNode(n)) solid.push(n)
      else if (air.has(n)) solid.push({ ...n, air: true })
      else rest.push(n)
    }
    taken = solid
    lastOut = solid.length ? rest : nodes
    return lastOut
  }

  function clear(g) {
    for (const it of g.items) {
      for (const m of it.materials) m.dispose()
      for (const t of it.textures) t.dispose()
      for (const x of it.geometries) x.dispose()
    }
    g.group.clear()
    g.items = []
    g.labels = []
  }

  function drop(id) {
    const g = groups.get(id)
    if (!g) return
    clear(g)
    if (g.group.parent) g.group.parent.remove(g.group)
    groups.delete(id)
  }

  /* 입체 위 글자: 공은 중심에, 상자는 윗면 바로 위에 놓는다. 화면 공간 글자층이 그린다 */
  function addLabel(g, spec, center, mesh, radius) {
    if (!spec.text) return
    g.labels.push({ id: spec.node.key, group: g.group, local: center, text: spec.text, size: LABEL_PX, weight: 600, align: 'center', ...labelInk(spec.rgb, spec.rgb), role: 'value', self: mesh, radius, opacity: spec.opacity })
  }

  /* billboard 글자와 떠 있는 글자: 2차원 그리기와 같은 기준점(가로 align, 세로 가운데) */
  function addText(g, spec) {
    const role = spec.node.billboard && String(spec.node.key).split(':')[1] !== 'weight' ? 'name' : 'value'
    g.labels.push({ id: spec.node.key, group: g.group, local: spec.center, text: spec.text, size: spec.size[0], weight: 500, align: spec.align, ...labelInk(spec.rgb), role, self: null, radius: 0, opacity: spec.opacity })
  }

  function build(g, nodes, box, unit, depth) {
    clear(g)
    for (const spec of solidSpecs(nodes, box, unit, depth)) {
      const it = { mesh: null, materials: [], textures: [], geometries: [] }
      if (spec.kind === 'text') { addText(g, spec); continue }
      const mat = look.solid(spec.rgb)
      const mesh = new THREE.Mesh(spec.kind === 'ball' ? sphere : cube, mat)
      mesh.position.set(...spec.center)
      if (spec.kind === 'ball') mesh.scale.setScalar(spec.size[0])
      else mesh.scale.set(...spec.size)
      mesh.userData.node = spec.node
      mesh.userData.opacity = spec.opacity
      g.group.add(mesh)
      it.mesh = mesh
      it.materials.push(mat)
      const [x, y, z] = spec.center
      if (spec.kind === 'ball') {
        const r = spec.size[0]
        // 판에서 떠 있으면 판까지 기둥을 내리고 판 위에 발자국을 남긴다
        if (z > r) {
          const stem = look.stem()
          const line = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(x, y, 0), new THREE.Vector3(x, y, z - r)])
          g.group.add(new THREE.Line(line, stem))
          it.geometries.push(line)
          const foot = look.foot()
          const f = new THREE.Mesh(disc, foot)
          f.position.set(x, y, 0.002)
          f.scale.setScalar(r * 0.85)
          g.group.add(f)
          it.materials.push(stem, foot)
        }
        addLabel(g, spec, spec.center, mesh, r)
      } else addLabel(g, spec, [x, y, z + spec.size[2] / 2 + (LABEL_PX * unit) / 2], mesh, 0)
      g.items.push(it)
    }
  }

  function setOpacity(g, op) {
    g.opacity = op
    for (const it of g.items) {
      const main = it.mesh ? it.mesh.material : null
      for (const m of it.materials) {
        const base = m === main ? it.mesh.userData.opacity : m.userData.base ?? (m.userData.base = m.opacity)
        m.opacity = base * op
        // 불투명한 입체는 깊이를 써서 뒤의 선과 판을 가린다
        if (m === main) {
          const t = m.opacity < 0.999
          if (m.transparent !== t) { m.transparent = t; m.needsUpdate = true }
        }
      }
    }
  }

  function sync(ctx, views, depth) {
    if (!ctx) return
    if (!look) look = solidLook()
    // 같은 입체 목록이면 판 나누기와 서명을 다시 하지 않는다
    if (taken !== splitFor) { splitFor = taken; split = taken.length ? splitPlates(taken) : new Map(); for (const p of split.values()) p.sig = signature(p.nodes) }
    const plates = split
    for (const id of [...groups.keys()]) {
      const e = views.get(id)
      if (!plates.has(id) || !e || e.view !== groups.get(id).view) { drop(id); ctx.stage.invalidate() }
    }
    for (const [id, plate] of plates) {
      const e = views.get(id)
      if (!e) continue
      let g = groups.get(id)
      if (!g) {
        g = { view: e.view, group: new THREE.Group(), sig: null, opacity: -1, items: [], labels: [] }
        e.view.group.add(g.group)
        groups.set(id, g)
      }
      const b = e.view.box
      const sig = `${plate.sig}|${Math.round(depth * 1000)}|${Math.round(b.x)},${Math.round(b.y)}`
      if (sig !== g.sig) { g.sig = sig; build(g, plate.nodes, b, ctx.unit, depth); g.opacity = -1; ctx.stage.invalidate() }
      const op = plateOpacity(e)
      if (Math.abs(g.opacity - op) > 1e-3) setOpacity(g, op)
    }
  }

  function pick(stage, x, y) {
    if (!stage || !groups.size) return null
    const { W, H } = stage.size()
    if (!W || !H) return null
    const meshes = []
    for (const g of groups.values()) {
      if (g.opacity < PICK_OPACITY || !g.view.group.visible) continue
      for (const it of g.items) if (it.mesh) meshes.push(it.mesh)
    }
    if (!meshes.length) return null
    for (const h of picker.cast(stage.camera, x, y, W, H, meshes)) {
      const n = h.object.userData.node
      if (n && n.src) return { node: n }
    }
    return null
  }

  /*
   * 보이는 판(불투명도가 거의 0 이 아닌 판)의 글자. opacity 에 판 불투명도를 곱한다.
   * 입체에 붙지 않은 글자의 radius 는 그 판 공들의 반지름 가운데값이다(공이 없으면 0). 표시 수준의 칸 한 변으로 쓴다
   */
  function labels() {
    const out = []
    for (const g of groups.values()) {
      if (!g.view.group.visible || g.opacity <= 0.02) continue
      const radii = g.labels.filter((l) => l.radius > 0).map((l) => l.radius).sort((a, b) => a - b)
      const mid = radii.length ? radii[Math.floor(radii.length / 2)] : 0
      for (const l of g.labels) out.push({ ...l, radius: l.radius || mid, opacity: l.opacity * g.opacity })
    }
    return out
  }

  function meshes() {
    const out = []
    for (const g of groups.values()) if (g.view.group.visible) for (const it of g.items) if (it.mesh) out.push(it.mesh)
    return out
  }

  return {
    take,
    sync,
    pick,
    labels,
    meshes,
    /* 지금 만든 입체 수(공과 상자. billboard 글자는 세지 않는다) */
    count() { let k = 0; for (const g of groups.values()) for (const it of g.items) if (it.mesh) k++; return k },
    dispose() {
      for (const id of [...groups.keys()]) drop(id)
      sphere.dispose(); cube.dispose(); disc.dispose()
      if (look) look.dispose()
      look = null
    },
  }
}

/*
 * 간선 위를 가는 점. parent 는 판 보기의 group, 좌표는 판 좌표다. look 은 solidLook() 결과다.
 * 반환 { set(a, b, t), hide(), dispose() }
 */
export function createEdgeRunner(parent, radius, look) {
  const mat = look.runner()
  const geo = new THREE.SphereGeometry(radius, 16, 12)
  const mesh = new THREE.Mesh(geo, mat)
  mesh.visible = false
  mesh.renderOrder = 9
  parent.add(mesh)
  return {
    set(a, b, t) { mesh.position.set(...pointOnEdge(a, b, t)); mesh.visible = true },
    hide() { mesh.visible = false },
    dispose() { parent.remove(mesh); geo.dispose(); mat.dispose() },
  }
}

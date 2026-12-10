// 판에 속하지 않는 입체: 장면 노드 box, ball 을 gfx/solids.js, gfx/points.js 의 도형 호출로 바꿔 무대에 놓는다.
// 입체 묶음은 그 노드가 속한 판 보기의 group 아래에 붙어 판의 자세를 따른다. 좌표는 plateGeometry.js 의 판 좌표와 같다.
// 입체에 붙는 글자, billboard 글자, 판에서 떠 있는 글자는 그리지 않고 글자 목록(labels)으로 내놓는다. 무대가 화면 공간 글자층에 그린다.

import * as THREE from 'three'
import { MeshMatcapNodeMaterial, MeshBasicNodeMaterial, LineBasicNodeMaterial } from 'three/webgpu'
import { SOLID_KINDS } from '../../scene/node.js'
import { splitPlates, liftOf, lineOfKey } from '../../scene/depth.js'
import { fillRgb, strokeRgb } from '../color.js'
import { signature } from './plateGeometry.js'
import { createPicker } from '../../gfx/pick.js'
import { createShapes, createStems } from '../../gfx/solids.js'
import { createPoints } from '../../gfx/points.js'

// 입체 색의 밝기 하한. 어두운 칸 색의 입체가 바탕에 묻히지 않게 한다
const TINT_FLOOR = 0.22
// 공과 상자에 붙는 글자의 크기(px)
const LABEL_PX = 13
// 포인터로 가리킬 수 있는 판의 불투명도 하한(stageRenderer 와 같은 값)
const PICK_OPACITY = 0.35
// 공과 발자국 인스턴스 묶음의 처음 크기. 넘치면 필요한 수의 두 배 이상인 2 의 거듭제곱으로 다시 만든다
const INSTANCE_START = 64

/* 공 n 개를 담을 묶음 크기: n 의 두 배 이상인 2 의 거듭제곱(INSTANCE_START 이상) */
export function instanceCapacity(n) {
  let cap = INSTANCE_START
  while (cap < 2 * n) cap *= 2
  return cap
}
// 흐려지는 공의 불투명도 단계 수. 단계마다 재질 하나를 함께 쓰는 인스턴스 묶음 하나로 그린다
export const FADE_LEVELS = 8

/* 흐려지는 공의 불투명도 단계(1..FADE_LEVELS-1). 0 이면 보이지 않으므로 그리지 않는다 */
export function fadeLevel(opacity) {
  return Math.max(0, Math.min(FADE_LEVELS - 1, Math.round(opacity * FADE_LEVELS)))
}

/* 입체 색에 밝기 하한을 적용한 sRGB 색 */
export function tintRgb(rgb) {
  return rgb.map((v) => TINT_FLOOR + (1 - TINT_FLOOR) * v)
}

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
  const tint = (m, rgb) => { m.color.setRGB(...tintRgb(rgb), THREE.SRGBColorSpace); return m }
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
 *   local 은 판 group 좌표, role 은 'value'(입체 위 값, 떠 있는 값) 또는 'name'(billboard 글자).
 *   self 는 그 글자가 붙은 입체: 메시, 또는 인스턴스 묶음의 공이면 { object, instanceId }.
 * meshes(): 가려짐 판정에 쓸 입체 메시(공 인스턴스 묶음 포함).
 * 불투명한 공, 그 기둥과 발자국은 판마다 인스턴스 묶음 하나씩으로 그리고 기록이 바뀌면 인스턴스 속성만 고친다.
 * 흐려지는 공(opacity < 1)은 불투명도를 FADE_LEVELS 단계로 반올림해 단계마다 인스턴스 묶음 하나로 그린다. 상자는 하나씩 메시로 그린다.
 */
export function createSolids() {
  let look = null
  let lastIn = null, lastOut = null, taken = []
  let split = new Map(), splitFor = null
  // 판 id -> { view, group, sig, opacity, items: [{ mesh, materials, textures, geometries }], labels, inst, ballNodes }
  const groups = new Map()
  // 판이 다시 만들어질 때 쓸 인스턴스 묶음(판 id -> inst). 렌더러가 셰이더를 새로 만들지 않게 묶음을 지우지 않고 둔다
  const pool = new Map()
  const shapes = createShapes()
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
    // 인스턴스 묶음은 지우지 않고 다시 붙인다
    if (g.inst) {
      for (const o of [g.inst.balls.object, g.inst.feet.object, g.inst.stems.object]) g.group.add(o)
      for (const b of g.inst.fade.values()) if (b.points) g.group.add(b.points.object)
    }
  }

  /* 불투명도 단계 하나의 공 묶음. 공이 capacity 를 넘으면 두 배 크기로 다시 만든다 */
  function fadeBatch(g, level, n) {
    let b = g.inst.fade.get(level)
    if (!b) {
      const mat = look.solid([1, 1, 1])
      mat.transparent = true
      mat.opacity = level / FADE_LEVELS
      mat.userData.base = mat.opacity
      b = { mat, capacity: 0, points: null, nodes: [] }
      g.inst.fade.set(level, b)
    }
    // 단계 묶음의 크기는 불투명한 공 묶음과 같게 둔다(같은 크기면 렌더러가 셰이더를 함께 쓴다)
    if (n > b.capacity || b.capacity < g.inst.capacity) {
      const cap = Math.max(instanceCapacity(n), g.inst.capacity)
      if (b.points) { g.group.remove(b.points.object); b.points.dispose() }
      b.points = createPoints({ shape: 'sphere', material: b.mat, capacity: cap, segments: 28 })
      g.group.add(b.points.object)
      b.capacity = cap
    }
    return b
  }

  /* 판 하나의 인스턴스 묶음. 공이 capacity 를 넘으면 공과 발자국 묶음을 두 배 크기로 다시 만든다 */
  function instancesFor(g, n) {
    if (!g.inst) {
      const mats = { balls: look.solid([1, 1, 1]), feet: look.foot(), stems: look.stem() }
      g.inst = { mats, capacity: 0, balls: null, feet: null, stems: createStems(mats.stems), fade: new Map() }
      g.group.add(g.inst.stems.object)
    }
    const inst = g.inst
    if (n > inst.capacity) {
      const cap = Math.max(instanceCapacity(n), inst.capacity)
      for (const k of ['balls', 'feet']) if (inst[k]) { g.group.remove(inst[k].object); inst[k].dispose() }
      inst.balls = createPoints({ shape: 'sphere', material: inst.mats.balls, capacity: cap, segments: 28 })
      inst.feet = createPoints({ shape: 'disc', material: inst.mats.feet, capacity: cap, segments: 28 })
      g.group.add(inst.balls.object, inst.feet.object)
      inst.capacity = cap
    }
    return inst
  }

  function dropInstances(g) {
    if (!g.inst) return
    g.inst.balls && g.inst.balls.dispose()
    g.inst.feet && g.inst.feet.dispose()
    g.inst.stems.dispose()
    for (const m of Object.values(g.inst.mats)) m.dispose()
    for (const b of g.inst.fade.values()) { if (b.points) b.points.dispose(); b.mat.dispose() }
    g.inst = null
  }

  /* 판 하나의 입체를 치운다. 인스턴스 묶음은 지우지 않고 pool 에 두어 같은 판 id 가 다시 오면 쓴다(keep 이 false 면 지운다) */
  function drop(id, keep = true) {
    const g = groups.get(id)
    if (!g) return
    clear(g)
    if (g.inst && keep) {
      for (const o of [...g.group.children]) g.group.remove(o)
      pool.set(id, g.inst)
      g.inst = null
    } else dropInstances(g)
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
    const specs = solidSpecs(nodes, box, unit, depth)
    const isBall = (spec) => spec.kind === 'ball'
    const solidBall = (spec) => isBall(spec) && spec.opacity >= 0.999
    const nBalls = specs.filter(isBall).length
    const inst = nBalls || g.inst ? instancesFor(g, nBalls) : null
    // 흐려지는 공: 단계별 개수를 먼저 세어 묶음을 마련한다
    const fadeCount = new Map()
    for (const spec of specs) if (isBall(spec) && !solidBall(spec)) { const k = fadeLevel(spec.opacity); if (k) fadeCount.set(k, (fadeCount.get(k) || 0) + 1) }
    const fades = new Map()
    if (inst) {
      for (const [k, n] of fadeCount) fades.set(k, { batch: fadeBatch(g, k, n), balls: [], nodes: [] })
      for (const [k, b] of inst.fade) if (!fades.has(k)) fades.set(k, { batch: b, balls: [], nodes: [] })
    }
    const balls = [], feet = [], stems = [], ballNodes = []
    for (const spec of specs) {
      const it = { mesh: null, materials: [], textures: [], geometries: [] }
      if (spec.kind === 'text') { addText(g, spec); continue }
      if (isBall(spec)) {
        const [x, y, z] = spec.center, r = spec.size[0]
        const solid = solidBall(spec)
        const fade = solid ? null : fades.get(fadeLevel(spec.opacity))
        if (!solid && !fade) continue
        const list = solid ? balls : fade.balls
        addLabel(g, spec, spec.center, { object: solid ? inst.balls.object : fade.batch.points.object, instanceId: list.length }, r)
        list.push({ at: spec.center, size: r, rgb: tintRgb(spec.rgb) })
        ;(solid ? ballNodes : fade.nodes).push(spec.node)
        // 판에서 떠 있으면 판까지 기둥을 내리고 판 위에 발자국을 남긴다
        if (z > r) { stems.push([[x, y, 0], [x, y, z - r]]); feet.push({ at: [x, y, 0.002], size: r * 0.85 }) }
        continue
      }
      // 상자: 하나씩 메시로 그린다
      const mat = look.solid(spec.rgb)
      const mesh = shapes.box(mat, spec.center, spec.size)
      mesh.userData.node = spec.node
      mesh.userData.opacity = spec.opacity
      g.group.add(mesh)
      it.mesh = mesh
      it.materials.push(mat)
      const [x, y, z] = spec.center
      addLabel(g, spec, [x, y, z + spec.size[2] / 2 + (LABEL_PX * unit) / 2], mesh, 0)
      g.items.push(it)
    }
    g.ballNodes = ballNodes
    if (inst) {
      inst.balls.set(balls)
      inst.feet.set(feet)
      inst.stems.set(stems)
      for (const f of fades.values()) { f.batch.points.set(f.balls); f.batch.nodes = f.nodes }
    }
  }

  function setOpacity(g, op) {
    g.opacity = op
    if (g.inst) {
      for (const m of Object.values(g.inst.mats)) {
        m.opacity = (m.userData.base ?? (m.userData.base = m.opacity)) * op
        // 불투명한 공은 깊이를 써서 뒤의 선과 판을 가린다
        if (m === g.inst.mats.balls) {
          const t = m.opacity < 0.999
          if (m.transparent !== t) { m.transparent = t; m.needsUpdate = true }
        }
      }
      for (const b of g.inst.fade.values()) b.mat.opacity = b.mat.userData.base * op
    }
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
        g = { view: e.view, group: new THREE.Group(), sig: null, opacity: -1, items: [], labels: [], inst: pool.get(id) || null, ballNodes: [] }
        pool.delete(id)
        if (g.inst) {
          g.group.add(g.inst.stems.object)
          for (const o of [g.inst.balls, g.inst.feet]) if (o) g.group.add(o.object)
          for (const b of g.inst.fade.values()) if (b.points) g.group.add(b.points.object)
        }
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
      if (g.inst && g.ballNodes.length) { g.inst.balls.object.userData.nodes = g.ballNodes; meshes.push(g.inst.balls.object) }
      if (g.inst) for (const b of g.inst.fade.values()) if (b.nodes.length) { b.points.object.userData.nodes = b.nodes; meshes.push(b.points.object) }
    }
    if (!meshes.length) return null
    for (const h of picker.cast(stage.camera, x, y, W, H, meshes)) {
      const n = h.object.userData.nodes ? h.object.userData.nodes[h.instanceId] : h.object.userData.node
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
    for (const g of groups.values()) {
      if (!g.view.group.visible) continue
      for (const it of g.items) if (it.mesh) out.push(it.mesh)
      if (g.inst && g.ballNodes.length) out.push(g.inst.balls.object)
      if (g.inst) for (const b of g.inst.fade.values()) if (b.nodes.length) out.push(b.points.object)
    }
    return out
  }

  return {
    take,
    sync,
    pick,
    labels,
    meshes,
    /* 지금 만든 입체 수(공과 상자. billboard 글자는 세지 않는다) */
    count() {
      let k = 0
      for (const g of groups.values()) {
        k += g.ballNodes.length
        if (g.inst) for (const b of g.inst.fade.values()) k += b.nodes.length
        for (const it of g.items) if (it.mesh) k++
      }
      return k
    },
    dispose() {
      for (const id of [...groups.keys()]) drop(id, false)
      for (const inst of pool.values()) dropInstances({ inst })
      pool.clear()
      shapes.dispose()
      if (look) look.dispose()
      look = null
    },
  }
}

// 판에 속하지 않는 입체: 장면 노드 box, ball 과 간선 위를 가는 점을 three 객체로 만든다.
// 입체 묶음은 그 노드가 속한 판 보기의 group 아래에 붙어 판의 자세를 따른다. 좌표는 plateGeometry.js 의 판 좌표와 같다.
// 입체에 붙는 글자와 billboard 글자 노드는 카메라를 향하는 작은 면(Sprite)이다.

import * as THREE from 'three'
import { MeshMatcapNodeMaterial, MeshBasicNodeMaterial, LineBasicNodeMaterial, SpriteNodeMaterial } from 'three/webgpu'
import { SOLID_KINDS } from '../../scene/node.js'
import { splitPlates } from '../../scene/depth.js'
import { fillRgb, strokeRgb } from '../color.js'
import { signature } from './plateGeometry.js'

// 입체 색의 밝기 하한. 어두운 칸 색의 입체가 바탕에 묻히지 않게 한다
const TINT_FLOOR = 0.22
// 글자 크기(px)와 글자 면 해상도 배수
const LABEL_PX = 13
const LABEL_RATIO = 2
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
    /* 글자 면 */
    label(texture) { return new SpriteNodeMaterial({ map: texture, transparent: true, depthWrite: false }) },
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
 * 판 하나의 입체 노드를 판 좌표의 도형 명세로 바꾼다. box 는 판 그림이 덮는 장면 px 범위, depth 는 높이 배수.
 * 반환: [{ node, kind, center: [x, y, z], size: ball 은 [r], box 는 [w, h, d], text 는 [글자 px], rgb, text, opacity }]
 * text 의 center 는 글자 면의 아래쪽 가운데이고 rgb 는 글자 색이다.
 */
export function solidSpecs(nodes, box, unit, depth) {
  const out = []
  for (const n of nodes) {
    if (!isSolidNode(n) || (n.opacity ?? 1) <= 0) continue
    const lift = (n.lift || 0) * unit * depth
    const px = (x) => (x - box.x - box.w / 2) * unit
    const py = (y) => (box.y + box.h / 2 - y) * unit
    if (n.kind === 'text') {
      if (!n.text) continue
      const size = n.size || 12
      // 왼쪽, 오른쪽 맞춤은 글자 폭(크기의 0.6 배 어림)의 절반만큼 가운데를 옮긴다
      const half = n.text.length * size * 0.3
      const x = n.align === 'left' || !n.align ? n.x + half : n.align === 'right' ? n.x - half : n.x
      out.push({ node: n, kind: 'text', rgb: strokeRgb(n, 'fg'), text: n.text, opacity: n.opacity ?? 1, center: [px(x), py(n.y), lift], size: [size] })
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

/* 글자 면: 글자 하나를 그린 캔버스 텍스처와 그 논리 크기(px) */
function labelTexture(text, rgb, px = LABEL_PX, ink = false) {
  const canvas = document.createElement('canvas')
  const g = canvas.getContext('2d')
  const font = `600 ${px}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`
  g.font = font
  const w = Math.ceil(g.measureText(text).width) + 6, h = px + 6
  canvas.width = w * LABEL_RATIO
  canvas.height = h * LABEL_RATIO
  g.scale(LABEL_RATIO, LABEL_RATIO)
  g.font = font
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  // 공 위 글자: 밝은 면에는 어두운 글자, 어두운 면에는 밝은 글자. ink 이면 rgb 가 글자 색이고 테두리는 어둡다
  const lum = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]
  const dark = !ink && lum > 0.55
  // 뒤로 지나가는 선과 구분되게 글자에 반대색 테두리를 두른다
  g.lineWidth = 3
  g.lineJoin = 'round'
  g.strokeStyle = dark ? 'rgba(244, 246, 248, 0.85)' : 'rgba(16, 21, 28, 0.85)'
  g.strokeText(text, w / 2, h / 2 + 0.5)
  g.fillStyle = ink ? `rgb(${rgb.map((v) => Math.round(v * 255)).join(',')})` : dark ? '#10151c' : '#f4f6f8'
  g.fillText(text, w / 2, h / 2 + 0.5)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return { texture, w, h }
}

/*
 * 무대의 입체 묶음.
 * take(nodes): 입체 노드를 떼어 두고 나머지를 돌려준다(입체가 없으면 받은 배열 그대로).
 * sync(ctx, views, depth): 떼어 둔 입체를 판 보기(views: 판 id -> { view, op: { x } } 또는 { view, opacity })마다 만들거나 고친다.
 * pick(stage, x, y): 캔버스 좌표에 보이는 가장 앞의 입체 { node }. 없으면 null.
 */
export function createSolids() {
  let look = null
  let lastIn = null, lastOut = null, taken = []
  // 판 id -> { view, group, sig, opacity, items: [{ mesh, materials, textures }] }
  const groups = new Map()
  const sphere = new THREE.SphereGeometry(1, 28, 18)
  const cube = new THREE.BoxGeometry(1, 1, 1)
  const disc = new THREE.CircleGeometry(1, 28)
  const raycaster = new THREE.Raycaster()
  const tmp = new THREE.Vector3(), dir = new THREE.Vector3(), fwd = new THREE.Vector3()

  function take(nodes) {
    if (nodes === lastIn) return lastOut
    lastIn = nodes
    const solid = [], rest = []
    for (const n of nodes) (isSolidNode(n) ? solid : rest).push(n)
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
  }

  function drop(id) {
    const g = groups.get(id)
    if (!g) return
    clear(g)
    if (g.group.parent) g.group.parent.remove(g.group)
    groups.delete(id)
  }

  /* 글자 면을 만든다. 공이면 그리기 직전에 카메라 쪽으로 옮겨 구에 가리지 않게 한다. 화면 위 자리는 공 중심과 같다 */
  function addLabel(g, it, spec, unit, center, radius) {
    if (!spec.text) return
    const { texture, w, h } = labelTexture(spec.text, spec.rgb)
    const mat = look.label(texture)
    const sprite = new THREE.Sprite(mat)
    sprite.scale.set(w * unit, h * unit, 1)
    sprite.position.set(...center)
    sprite.renderOrder = 10
    if (radius > 0) {
      const local = new THREE.Vector3(...center)
      sprite.onBeforeRender = (renderer, scene, camera) => {
        g.group.localToWorld(tmp.copy(local))
        // 카메라와 공 중심을 잇는 선 위에서 글자 면이 구의 가장 앞보다 앞에 오는 거리(판 group 배율은 1)
        camera.getWorldDirection(fwd)
        dir.copy(camera.position).sub(tmp).normalize()
        const cos = Math.max(0.3, -dir.dot(fwd))
        tmp.addScaledVector(dir, (radius * 1.06) / cos)
        sprite.position.copy(g.group.worldToLocal(tmp))
        sprite.updateMatrixWorld()
      }
    }
    g.group.add(sprite)
    it.materials.push(mat)
    it.textures.push(texture)
  }

  /* billboard 글자: 기준점 바로 위에 글자 면의 아래쪽 가운데를 맞춘다 */
  function addText(g, it, spec, unit) {
    const { texture, w, h } = labelTexture(spec.text, spec.rgb, spec.size[0], true)
    const mat = look.label(texture)
    mat.userData.base = spec.opacity
    const sprite = new THREE.Sprite(mat)
    sprite.center.set(0.5, -0.1)
    sprite.scale.set(w * unit, h * unit, 1)
    sprite.position.set(...spec.center)
    sprite.renderOrder = 10
    g.group.add(sprite)
    it.materials.push(mat)
    it.textures.push(texture)
  }

  function build(g, nodes, box, unit, depth) {
    clear(g)
    for (const spec of solidSpecs(nodes, box, unit, depth)) {
      const it = { mesh: null, materials: [], textures: [], geometries: [] }
      if (spec.kind === 'text') { addText(g, it, spec, unit); g.items.push(it); continue }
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
        addLabel(g, it, spec, unit, spec.center, r)
      } else addLabel(g, it, spec, unit, [x, y, z + spec.size[2] / 2 + (LABEL_PX * unit) / 2], 0)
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
    const plates = taken.length ? splitPlates(taken) : new Map()
    for (const id of [...groups.keys()]) {
      const e = views.get(id)
      if (!plates.has(id) || !e || e.view !== groups.get(id).view) { drop(id); ctx.stage.invalidate() }
    }
    for (const [id, plate] of plates) {
      const e = views.get(id)
      if (!e) continue
      let g = groups.get(id)
      if (!g) {
        g = { view: e.view, group: new THREE.Group(), sig: null, opacity: -1, items: [] }
        e.view.group.add(g.group)
        groups.set(id, g)
      }
      const b = e.view.box
      const sig = `${signature(plate.nodes)}|${Math.round(depth * 1000)}|${Math.round(b.x)},${Math.round(b.y)}`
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
    raycaster.setFromCamera(new THREE.Vector2((x / W) * 2 - 1, -((y / H) * 2 - 1)), stage.camera)
    for (const h of raycaster.intersectObjects(meshes, false)) {
      const n = h.object.userData.node
      if (n && n.src) return { node: n }
    }
    return null
  }

  return {
    take,
    sync,
    pick,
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

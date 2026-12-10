// 입체 도형: 모서리가 둥근 상자의 정점 자료(순수 함수), 정점 자료로 만드는 메시 도형, 구, 상자, 원판, 기둥.
// 좌표계는 부르는 쪽 것을 그대로 쓴다. 상자의 바닥은 z = 0 이고 z 가 위다. 색은 sRGB 0..1 로 받는다.

import * as THREE from 'three'
import { linearRgb } from './vertexColor.js'
import { createPoints } from './points.js'

// 모서리 하나의 호를 나누는 수, 위 모서리 깎은 면을 나누는 수
export const ARC_STEPS = 2
export const BEVEL_STEPS = 2

/*
 * 둥근 사각형 { x0, y0, x1, y1, r } 의 윤곽 점과 바깥 법선 [{ x, y, nx, ny }].
 * 반시계 방향이고 모서리마다 steps + 1 점이다(첫 모서리는 x1, y0 쪽)
 */
export function roundedRect({ x0, y0, x1, y1, r }, steps = ARC_STEPS) {
  const corners = [[x1 - r, y0 + r, -Math.PI / 2], [x1 - r, y1 - r, 0], [x0 + r, y1 - r, Math.PI / 2], [x0 + r, y0 + r, Math.PI]]
  const pts = []
  for (const [cx, cy, a0] of corners) {
    for (let s = 0; s <= steps; s++) {
      const a = a0 + (s / steps) * (Math.PI / 2)
      const nx = Math.cos(a), ny = Math.sin(a)
      pts.push({ x: cx + nx * r, y: cy + ny * r, nx, ny })
    }
  }
  return pts
}

/* 고리 두 개(점 수 m, 시작 번호 a, b) 사이의 띠를 삼각형으로 잇는다 */
export function band(index, a, b, m) {
  for (let i = 0; i < m; i++) {
    const j = (i + 1) % m
    index.push(a + i, a + j, b + j, a + i, b + j, b + i)
  }
}

/* 재질 칸별 인덱스 목록을 이어 붙이고 그룹 { start, count, materialIndex } 을 만든다 */
export function joinGroups(lists) {
  const index = [], groups = []
  lists.forEach((list, k) => {
    if (!list.length) return
    groups.push({ start: index.length, count: list.length, materialIndex: k })
    for (const v of list) index.push(v)
  })
  return { index, groups }
}

/* ring 의 점마다 vert 를 부르고 첫 점의 번호를 돌려준다 */
function ringOf(ring, vert, at) {
  let start = -1
  ring.forEach((p, i) => { const k = at(p); if (i === 0) start = k })
  return start
}

/*
 * 둥근 상자 b({ z: 윗면 높이, rb: 위 모서리를 깎는 반경 })의 깎은 위 모서리와 윗면을 낸다.
 * ring 은 roundedRect(b) 의 결과. vert(x, y, z, nx, ny, nz) 는 정점을 더하고 그 번호를 돌려준다. 삼각형 번호는 list 에 더한다
 */
export function blockCap(b, ring, vert, list, steps = BEVEL_STEPS) {
  const m = ring.length
  // 깎은 위 모서리: 옆면 꼭대기(z - rb)에서 안쪽 rb 의 윗면 가장자리까지 사분원
  const rings = []
  for (let s = 0; s <= steps; s++) {
    const a = (s / steps) * (Math.PI / 2)
    const off = -b.rb + b.rb * Math.cos(a), h = b.z - b.rb + b.rb * Math.sin(a)
    rings.push(ringOf(ring, vert, (p) => vert(p.x + p.nx * off, p.y + p.ny * off, h, p.nx * Math.cos(a), p.ny * Math.cos(a), Math.sin(a))))
  }
  for (let s = 0; s < steps; s++) band(list, rings[s], rings[s + 1], m)
  // 윗면: 가운데 점에서 부채꼴
  const c = vert((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, b.z, 0, 0, 1)
  const top = ringOf(ring, vert, (p) => vert(p.x - p.nx * b.rb, p.y - p.ny * b.rb, b.z, 0, 0, 1))
  for (let i = 0; i < m; i++) list.push(c, top + i, top + ((i + 1) % m))
}

/* 둥근 상자의 옆면: 바닥(z = 0)에서 깎은 위 모서리가 시작하는 높이(z - rb)까지 띠. vert, list 는 blockCap 과 같다 */
export function blockWall(b, ring, vert, list) {
  const starts = [0, b.z - b.rb].map((h) => ringOf(ring, vert, (p) => vert(p.x, p.y, h, p.nx, p.ny, 0)))
  band(list, starts[0], starts[1], ring.length)
}

/*
 * 정점 자료로 메시 도형을 만든다. d: { position, normal, uv, index, groups?, flash?, color?(sRGB) }.
 * color 가 true 면 d.color 를 선형 색으로 바꿔 정점 색으로 넣는다. flash 는 점마다 1개 값의 속성이다
 */
export function solidGeometry(d, { color = false } = {}) {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(d.position, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(d.normal, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(d.uv, 2))
  if (d.flash) g.setAttribute('flash', new THREE.Float32BufferAttribute(d.flash, 1))
  if (color) g.setAttribute('color', new THREE.BufferAttribute(linearRgb(d.color), 3))
  g.setIndex(d.index)
  for (const gr of d.groups || []) g.addGroup(gr.start, gr.count, gr.materialIndex)
  return g
}

/* 위치 목록(점마다 x, y, z)의 앞 n 점을 담는 경계 구 */
export function boundingSphereOf(position, n) {
  if (!n) return new THREE.Sphere(new THREE.Vector3(), 0)
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity
  for (let i = 0; i < n * 3; i += 3) {
    const x = position[i], y = position[i + 1], z = position[i + 2]
    if (x < x0) x0 = x; if (x > x1) x1 = x
    if (y < y0) y0 = y; if (y > y1) y1 = y
    if (z < z0) z0 = z; if (z > z1) z1 = z
  }
  const c = new THREE.Vector3((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)
  let r2 = 0
  for (let i = 0; i < n * 3; i += 3) {
    const dx = position[i] - c.x, dy = position[i + 1] - c.y, dz = position[i + 2] - c.z
    const d = dx * dx + dy * dy + dz * dz
    if (d > r2) r2 = d
  }
  return new THREE.Sphere(c, Math.sqrt(r2))
}

/*
 * 내용을 바꿔 쓰는 도형 하나. layout 은 속성 이름과 성분 수({ position: 3, normal: 3, uv: 2, ... }), index 는 인덱스를 쓰는지.
 * set(d): d 는 속성 이름별 수 배열과 index, groups. color 속성은 sRGB 로 받아 선형 색으로 바꾼다.
 *   용량 안이면 버퍼에 제자리로 쓰고 drawRange, groups, 경계 구를 고친다. 모자라면 두 배 이상의 용량으로 도형을 새로 만들고 true 를 돌려준다
 *   (그때 부르는 쪽은 메시의 geometry 를 이 객체의 geometry 로 바꾼다).
 * clear(): 그릴 범위를 0 으로 둔다(버퍼와 용량은 그대로).
 * 반환 { geometry, set(d), clear(), capacity(), dispose() }
 */
export function createDynamicGeometry(layout, { index = true, vertices = 64, indices = 192 } = {}) {
  let geometry = null, capV = 0, capI = 0
  function alloc(v, i) {
    capV = v; capI = i
    const g = new THREE.BufferGeometry()
    for (const [name, k] of Object.entries(layout)) {
      const a = new THREE.BufferAttribute(new Float32Array(capV * k), k)
      a.setUsage(THREE.DynamicDrawUsage)
      g.setAttribute(name, a)
    }
    if (index) {
      const ix = new THREE.BufferAttribute(new Uint32Array(capI), 1)
      ix.setUsage(THREE.DynamicDrawUsage)
      g.setIndex(ix)
    }
    g.setDrawRange(0, 0)
    if (geometry) geometry.dispose()
    geometry = g
  }
  alloc(vertices, index ? indices : 0)
  return {
    get geometry() { return geometry },
    set(d) {
      const nv = d.position.length / 3, ni = index ? d.index.length : 0
      let grown = false
      if (nv > capV || ni > capI) {
        let v = capV, i = Math.max(1, capI)
        while (v < nv) v *= 2
        while (index && i < ni) i *= 2
        alloc(v, index ? i : 0)
        grown = true
      }
      for (const [name, k] of Object.entries(layout)) {
        const a = geometry.getAttribute(name)
        const src = name === 'color' ? linearRgb(d.color) : d[name]
        if (!src) continue
        a.array.set(src)
        a.clearUpdateRanges()
        a.addUpdateRange(0, nv * k)
        a.needsUpdate = true
      }
      if (index) {
        const ix = geometry.getIndex()
        ix.array.set(d.index)
        ix.clearUpdateRanges()
        ix.addUpdateRange(0, ni)
        ix.needsUpdate = true
      }
      geometry.setDrawRange(0, index ? ni : nv)
      geometry.clearGroups()
      for (const gr of d.groups || []) geometry.addGroup(gr.start, gr.count, gr.materialIndex)
      geometry.boundingSphere = boundingSphereOf(d.position, nv)
      geometry.boundingBox = null
      return grown
    },
    clear() {
      geometry.setDrawRange(0, 0)
      geometry.clearGroups()
      geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 0)
    },
    capacity() { return { vertices: capV, indices: capI } },
    dispose() { geometry.dispose() },
  }
}

/*
 * 여러 입체가 함께 쓰는 단위 도형과 그 도형으로 만드는 메시. 재질은 부르는 쪽이 준다.
 * 반환 { ball(material, center, r), box(material, center, [w, h, d]), foot(material, center, r), stem(material, from, to), dispose() }.
 * stem 은 { object(Line), geometry } 를 돌려주고 그 geometry 는 부르는 쪽이 지운다
 */
export function createShapes() {
  const sphere = new THREE.SphereGeometry(1, 28, 18)
  const cube = new THREE.BoxGeometry(1, 1, 1)
  const disc = new THREE.CircleGeometry(1, 28)
  return {
    /* 가운데 center, 반지름 r 인 구 */
    ball(material, center, r) {
      const m = new THREE.Mesh(sphere, material)
      m.position.set(...center)
      m.scale.setScalar(r)
      return m
    },
    /* 가운데 center, 세 변 size 인 상자 */
    box(material, center, size) {
      const m = new THREE.Mesh(cube, material)
      m.position.set(...center)
      m.scale.set(...size)
      return m
    },
    /* center 에 놓인 반지름 r 의 원판(+z 를 향한다) */
    foot(material, center, r) {
      const m = new THREE.Mesh(disc, material)
      m.position.set(...center)
      m.scale.setScalar(r)
      return m
    },
    /* from 에서 to 까지 한 줄 선 */
    stem(material, from, to) {
      const geometry = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(...from), new THREE.Vector3(...to)])
      return { object: new THREE.Line(geometry, material), geometry }
    },
    dispose() { sphere.dispose(); cube.dispose(); disc.dispose() },
  }
}

/*
 * 구가 많을 때 인스턴스 하나로 그리는 경로. balls: [{ at: [x, y, z], size: 반지름, rgb }].
 * 반환은 points.js 의 createPoints 와 같다({ object, set(balls), count(), dispose() })
 */
export function createBallInstances(material, capacity = 256) {
  return createPoints({ shape: 'sphere', material, capacity, segments: 28 })
}

/* 기둥 목록 [[from, to], ...] 의 선분 정점 위치(점마다 x, y, z) */
export function stemPositions(pairs) {
  const out = new Float32Array(pairs.length * 6)
  pairs.forEach(([a, b], i) => { out.set(a, i * 6); out.set(b, i * 6 + 3) })
  return out
}

/*
 * 여러 기둥을 한 줄 선 묶음(LineSegments) 하나로 그린다. 반환 { object, set(pairs), count(), dispose() }.
 * set 은 정점 버퍼에 제자리로 쓰고 drawRange 로 그릴 범위를 정한다. 용량이 모자랄 때만 두 배 크기의 도형으로 바꾼다.
 * dispose 는 도형만 지운다(재질은 부르는 쪽 것)
 */
export function createStems(material) {
  const geo = createDynamicGeometry({ position: 3 }, { index: false })
  const object = new THREE.LineSegments(geo.geometry, material)
  let n = 0
  return {
    object,
    set(pairs) {
      if (geo.set({ position: stemPositions(pairs) })) object.geometry = geo.geometry
      n = pairs.length
    },
    count() { return n },
    dispose() { geo.dispose() },
  }
}

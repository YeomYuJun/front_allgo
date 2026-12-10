import { describe, it, expect } from 'vitest'
import * as THREE from 'three'
import { srgbToLinear, linearRgb } from '../vertexColor.js'
import { createSegments, headPoints, segmentColors, lineMesh, createLines, pointOnEdge, HEAD_SPREAD } from '../lines.js'
import { roundedRect, band, joinGroups, blockCap, blockWall, solidGeometry, createShapes, stemPositions, createStems, createDynamicGeometry, boundingSphereOf, ARC_STEPS, BEVEL_STEPS } from '../solids.js'
import { pointMatrices, pointColors, createPoints, emptyMatrices } from '../points.js'
import { createPicker } from '../pick.js'

/* 정점과 법선을 모으는 vert 콜백 */
function sink() {
  const position = [], normal = []
  return {
    position, normal,
    vert: (x, y, z, nx, ny, nz) => { position.push(x, y, z); normal.push(nx, ny, nz); return position.length / 3 - 1 },
  }
}

describe('vertexColor', () => {
  it('matches three sRGB to linear conversion', () => {
    const c = new THREE.Color().setRGB(0.2, 0.5, 0.9, THREE.SRGBColorSpace)
    const [r, g, b] = linearRgb([0.2, 0.5, 0.9])
    expect([r, g, b].map((v) => +v.toFixed(6))).toEqual([c.r, c.g, c.b].map((v) => +v.toFixed(6)))
    expect(srgbToLinear(0)).toBe(0)
    expect(srgbToLinear(1)).toBeCloseTo(1)
  })

  it('multiplies each color by its gain', () => {
    const out = linearRgb([1, 1, 1, 1, 1, 1], [1, 2])
    expect(out[3]).toBeCloseTo(2 * out[0])
  })
})

describe('lines', () => {
  it('collects segments with color times alpha and a gain per point', () => {
    const s = createSegments()
    s.add([0, 0, 0], [1, 2, 3], [1, 0.5, 0], 0.5, 2)
    expect(s.data()).toEqual({ position: [0, 0, 0, 1, 2, 3], color: [0.5, 0.25, 0, 0.5, 0.25, 0], glow: [2, 2] })
  })

  it('puts arrow head points behind the tip at the spread angle', () => {
    const [a, b] = headPoints([10, 0], [0, 0], 5)
    expect(Math.hypot(a[0] - 10, a[1])).toBeCloseTo(5)
    expect(a[0]).toBeCloseTo(10 - 5 * Math.cos(HEAD_SPREAD))
    expect(a[1]).toBeCloseTo(-b[1])
  })

  it('segmentColors applies the gain after linearizing', () => {
    const lin = linearRgb([0.5, 0.5, 0.5])
    expect(segmentColors({ color: [0.5, 0.5, 0.5], glow: [3] })[0]).toBeCloseTo(lin[0] * 3)
  })

  it('lineMesh and createLines build one instanced segment per pair of points', () => {
    const mat = new THREE.MeshBasicMaterial()
    const d = { position: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1], color: new Array(12).fill(0.5), glow: [1, 1, 1, 1] }
    expect(lineMesh(d, mat).geometry.getAttribute('instanceStart').count).toBe(2)
    const l = createLines(mat, 2)
    const g0 = l.object.geometry
    l.set(d)
    expect(l.object.geometry.instanceCount).toBe(2)
    // 용량 안이면 도형을 바꾸지 않고 제자리로 쓴다
    l.set({ position: d.position.slice(0, 6), color: d.color.slice(0, 6), glow: [1, 1] })
    expect(l.object.geometry).toBe(g0)
    expect(l.object.geometry.instanceCount).toBe(1)
    // 모자라면 두 배 크기의 도형으로 바꾼다
    l.set({ position: [...d.position, ...d.position], color: [...d.color, ...d.color], glow: [1, 1, 1, 1, 1, 1, 1, 1] })
    expect(l.object.geometry).not.toBe(g0)
    expect(l.object.geometry.instanceCount).toBe(4)
    expect(l.object.geometry.getAttribute('instanceStart').count).toBe(4)
    l.dispose()
  })

  it('pointOnEdge moves from a to b and clamps t', () => {
    expect(pointOnEdge([0, 0, 0], [2, 4, 6], 0.5)).toEqual([1, 2, 3])
    expect(pointOnEdge([0, 0, 0], [2, 4, 6], 2)).toEqual([2, 4, 6])
  })
})

describe('solids', () => {
  const b = { x0: 0, y0: 0, x1: 4, y1: 2, r: 0.5, z: 3, rb: 0.35 }

  it('roundedRect gives steps + 1 points per corner with unit outward normals on the box', () => {
    const ring = roundedRect(b)
    expect(ring).toHaveLength(4 * (ARC_STEPS + 1))
    for (const p of ring) {
      expect(Math.hypot(p.nx, p.ny)).toBeCloseTo(1)
      expect(p.x).toBeGreaterThanOrEqual(-1e-9); expect(p.x).toBeLessThanOrEqual(4 + 1e-9)
    }
    expect(ring[0]).toMatchObject({ x: 3.5, y: 0, nx: expect.closeTo(0), ny: -1 })
  })

  it('blockCap makes bevel rings and a top fan', () => {
    const ring = roundedRect(b), m = ring.length, s = sink(), list = []
    blockCap(b, ring, s.vert, list)
    expect(s.position.length / 3).toBe((BEVEL_STEPS + 1) * m + 1 + m)
    expect(list.length).toBe(BEVEL_STEPS * m * 6 + m * 3)
    // 윗면 점은 모두 높이 z, 법선 위쪽
    const top = s.position.slice(-3 * m)
    for (let i = 2; i < top.length; i += 3) expect(top[i]).toBeCloseTo(3)
    expect(Math.max(...list)).toBe(s.position.length / 3 - 1)
  })

  it('blockWall makes a band from z 0 to z - rb', () => {
    const ring = roundedRect(b), m = ring.length, s = sink(), list = []
    blockWall(b, ring, s.vert, list)
    expect(s.position.length / 3).toBe(2 * m)
    expect(list.length).toBe(m * 6)
    expect(s.position[2]).toBe(0)
    expect(s.position[3 * m + 2]).toBeCloseTo(3 - 0.35)
  })

  it('band and joinGroups', () => {
    const idx = []
    band(idx, 0, 3, 3)
    expect(idx).toHaveLength(18)
    expect(joinGroups([[1, 2, 3], [], [4, 5, 6]])).toEqual({ index: [1, 2, 3, 4, 5, 6], groups: [{ start: 0, count: 3, materialIndex: 0 }, { start: 3, count: 3, materialIndex: 2 }] })
  })

  it('solidGeometry sets attributes, linear vertex colors and groups', () => {
    const d = { position: [0, 0, 0, 1, 0, 0, 0, 1, 0], normal: [0, 0, 1, 0, 0, 1, 0, 0, 1], uv: [0, 0, 1, 0, 0, 1], flash: [0, 1, 0], color: [1, 1, 1, 0.5, 0.5, 0.5, 0, 0, 0], index: [0, 1, 2], groups: [{ start: 0, count: 3, materialIndex: 1 }] }
    const g = solidGeometry(d, { color: true })
    expect(g.getAttribute('flash').count).toBe(3)
    expect(g.getAttribute('color').array[3]).toBeCloseTo(srgbToLinear(0.5))
    expect(g.groups).toEqual([{ start: 0, count: 3, materialIndex: 1 }])
    expect(solidGeometry(d).getAttribute('color')).toBeUndefined()
  })

  it('createShapes places and scales unit shapes', () => {
    const s = createShapes()
    const mat = new THREE.MeshBasicMaterial()
    const ball = s.ball(mat, [1, 2, 3], 0.5)
    expect(ball.position.toArray()).toEqual([1, 2, 3])
    expect(ball.scale.toArray()).toEqual([0.5, 0.5, 0.5])
    expect(s.box(mat, [0, 0, 1], [2, 3, 4]).scale.toArray()).toEqual([2, 3, 4])
    const stem = s.stem(mat, [0, 0, 0], [0, 0, 2])
    expect(stem.geometry.getAttribute('position').count).toBe(2)
    s.dispose()
  })
})

describe('createDynamicGeometry', () => {
  const tri = (k) => ({
    position: [0, 0, 0, k, 0, 0, 0, k, 0], normal: [0, 0, 1, 0, 0, 1, 0, 0, 1], uv: [0, 0, 1, 0, 0, 1],
    color: [1, 1, 1, 0.5, 0.5, 0.5, 0, 0, 0], index: [0, 1, 2], groups: [{ start: 0, count: 3, materialIndex: 1 }],
  })

  it('writes in place, sets the draw range, groups, linear colors and bounds', () => {
    const geo = createDynamicGeometry({ position: 3, normal: 3, uv: 2, color: 3 }, { vertices: 4, indices: 6 })
    const g0 = geo.geometry
    expect(geo.set(tri(2))).toBe(false)
    expect(geo.geometry).toBe(g0)
    expect(g0.drawRange.count).toBe(3)
    expect(g0.groups).toEqual([{ start: 0, count: 3, materialIndex: 1 }])
    expect(g0.getAttribute('color').array[3]).toBeCloseTo(srgbToLinear(0.5))
    expect(g0.boundingSphere.radius).toBeCloseTo(Math.hypot(1, 1))
    const v0 = g0.getAttribute('position').version
    geo.set(tri(4))
    expect(g0.getAttribute('position').version).toBeGreaterThan(v0)
    expect(g0.getAttribute('position').array[3]).toBe(4)
    geo.dispose()
  })

  it('grows to a new geometry with at least twice the capacity when the data does not fit', () => {
    const geo = createDynamicGeometry({ position: 3 }, { vertices: 2, indices: 3 })
    const g0 = geo.geometry
    expect(geo.set({ position: new Array(15).fill(1), index: [0, 1, 2, 2, 3, 4] })).toBe(true)
    expect(geo.geometry).not.toBe(g0)
    expect(geo.capacity()).toEqual({ vertices: 8, indices: 6 })
    expect(geo.geometry.drawRange.count).toBe(6)
    geo.dispose()
  })

  it('boundingSphereOf uses only the first n points', () => {
    const b = boundingSphereOf([0, 0, 0, 2, 0, 0, 100, 0, 0], 2)
    expect(b.center.x).toBeCloseTo(1)
    expect(b.radius).toBeCloseTo(1)
  })
})

describe('stems', () => {
  it('stemPositions and createStems put one segment per pair', () => {
    const pairs = [[[0, 0, 0], [0, 0, 2]], [[1, 1, 0], [1, 1, 3]]]
    expect(Array.from(stemPositions(pairs))).toEqual([0, 0, 0, 0, 0, 2, 1, 1, 0, 1, 1, 3])
    const s = createStems(new THREE.LineBasicMaterial())
    const g0 = s.object.geometry
    s.set(pairs)
    expect(s.count()).toBe(2)
    expect(s.object.geometry).toBe(g0)
    expect(s.object.geometry.drawRange.count).toBe(4)
    expect(Array.from(s.object.geometry.getAttribute('position').array.slice(0, 12))).toEqual(Array.from(stemPositions(pairs)))
    s.dispose()
  })
})

describe('points', () => {
  const pts = [{ at: [1, 2, 3], size: 0.5, rgb: [1, 0, 0] }, { at: [0, 0, 0], size: 2 }]

  it('pointMatrices puts the size on the diagonal and the point in the last column', () => {
    const m = pointMatrices(pts)
    expect(Array.from(m.slice(0, 16))).toEqual([0.5, 0, 0, 0, 0, 0.5, 0, 0, 0, 0, 0.5, 0, 1, 2, 3, 1])
    const mat = new THREE.Matrix4().fromArray(m, 16)
    expect(new THREE.Vector3(1, 0, 0).applyMatrix4(mat).toArray()).toEqual([2, 0, 0])
  })

  it('emptyMatrices are zero size with w 1 so bounds stay finite', () => {
    const m = new THREE.Matrix4().fromArray(emptyMatrices(1))
    expect(new THREE.Vector3(5, 5, 5).applyMatrix4(m).toArray()).toEqual([0, 0, 0])
  })

  it('pointColors is linear and white when no color is given', () => {
    expect(Array.from(pointColors(pts))).toEqual([1, 0, 0, 1, 1, 1])
  })

  it('createPoints draws at most capacity points', () => {
    const p = createPoints({ capacity: 1 })
    p.set(pts)
    expect(p.count()).toBe(1)
    expect(p.object.instanceMatrix.array[12]).toBe(1)
    const q = createPoints({ shape: 'disc' })
    q.set(pts)
    expect(q.count()).toBe(2)
    expect(q.object.geometry.type).toBe('CircleGeometry')
    // 행렬 버퍼 크기는 capacity 로 고정하고 쓰지 않는 칸은 크기 0 이다
    expect(q.object.count).toBe(256)
    expect(Array.from(q.object.instanceMatrix.array.slice(32, 48))).toEqual([...new Array(15).fill(0), 1])
    p.dispose(); q.dispose()
  })
})

describe('occlusion with instanced balls', () => {
  it('skips only the instance a label belongs to', () => {
    const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100)
    camera.position.set(0, 0, 10)
    camera.lookAt(0, 0, 0)
    camera.updateMatrixWorld()
    const balls = createPoints({ capacity: 4 })
    // 0 번 공의 중심과 카메라 사이에 1 번 공이 있다. 2 번 공은 옆에 있다
    balls.set([{ at: [0, 0, 0], size: 1 }, { at: [0, 0, 4], size: 1 }, { at: [5, 0, 0], size: 1 }])
    balls.object.updateMatrixWorld()
    const picker = createPicker()
    const list = [balls.object]
    expect(picker.occluded(camera, [0, 0, 0], { list, skip: { object: balls.object, instanceId: 0 } })).toBe(true)
    expect(picker.occluded(camera, [5, 0, 0], { list, skip: { object: balls.object, instanceId: 2 } })).toBe(false)
    expect(picker.occluded(camera, [5, 0, 0], { list })).toBe(true)
    balls.dispose()
  })
})

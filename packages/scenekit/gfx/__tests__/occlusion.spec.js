import { describe, it, expect } from 'vitest'
import * as THREE from 'three'
import { createPicker, raySphere, instanceSpheres, createOcclusionCache } from '../pick.js'
import { createPoints } from '../points.js'
import { occlusionKey } from '../../render/stage3d/screenText.js'

function cameraAt(z) {
  const c = new THREE.PerspectiveCamera(50, 1, 0.1, 100)
  c.position.set(0, 0, z)
  c.lookAt(0, 0, 0)
  c.updateMatrixWorld()
  return c
}

/* three 의 intersectObjects 로 한 이전 방식의 판정 */
function reference(camera, p, list, skip, eps) {
  const from = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld)
  const dir = new THREE.Vector3(...p).sub(from)
  const dist = dir.length()
  const rc = new THREE.Raycaster(from, dir.normalize(), 0, dist - eps)
  rc.camera = camera
  const skips = skip ? [skip] : []
  return rc.intersectObjects(list, false).some((h) => !skips.some((k) => k === h.object || (k && k.object === h.object && k.instanceId === h.instanceId)))
}

describe('raySphere', () => {
  it('hits a sphere on the ray within far and misses beside it or beyond far', () => {
    expect(raySphere([0, 0, 0], [0, 0, 1], 10, [0, 0, 5], 1)).toBe(true)
    expect(raySphere([0, 0, 0], [0, 0, 1], 10, [3, 0, 5], 1)).toBe(false)
    expect(raySphere([0, 0, 0], [0, 0, 1], 3, [0, 0, 5], 1)).toBe(false)
    expect(raySphere([0, 0, 0], [0, 0, 1], 10, [0, 0, -5], 1)).toBe(false)
    expect(raySphere([0, 0, 0], [0, 0, 1], 10, [0, 0, 5], 0)).toBe(false)
  })
})

describe('instanceSpheres', () => {
  it('gives world bounding spheres per instance and zero radius for empty slots', () => {
    const p = createPoints({ capacity: 3 })
    p.set([{ at: [1, 2, 3], size: 0.5 }])
    p.object.position.set(10, 0, 0)
    p.object.updateMatrixWorld()
    const s = instanceSpheres(p.object)
    expect(Array.from(s.slice(0, 4)).map((v) => +v.toFixed(4))).toEqual([11, 2, 3, 0.5])
    expect(s[7]).toBe(0)
    p.dispose()
  })
})

describe('occluded', () => {
  it('gives the same answers as intersecting every object', () => {
    const camera = cameraAt(12)
    const balls = createPoints({ capacity: 64 })
    const pts = []
    // 고정된 의사 난수로 공을 흩어 놓는다
    let seed = 7
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
    for (let i = 0; i < 40; i++) pts.push({ at: [rnd() * 6 - 3, rnd() * 6 - 3, rnd() * 6 - 3], size: 0.2 + rnd() * 0.4 })
    balls.set(pts)
    balls.object.updateMatrixWorld()
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(4, 4), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }))
    plate.position.set(0, 0, 1)
    plate.updateMatrixWorld()
    const list = [balls.object, plate]
    const picker = createPicker()
    let agree = 0
    pts.forEach((p, i) => {
      const skip = { object: balls.object, instanceId: i }
      expect(picker.occluded(camera, p.at, { list, skip, eps: 0.02 })).toBe(reference(camera, p.at, list, skip, 0.02))
      agree++
    })
    expect(agree).toBe(40)
    expect(picker.occluded(camera, [0, 0, -2], { list: [plate] })).toBe(true)
    expect(picker.occluded(camera, [0, 0, -2], { list: [plate], skip: plate })).toBe(false)
    balls.dispose()
  })
})

describe('createOcclusionCache', () => {
  it('reuses results while the key is the same and recomputes within the budget after it changes', () => {
    let t = 0
    const cache = createOcclusionCache({ budgetMs: 3, now: () => t })
    let calls = 0
    const compute = () => { calls++; t += 2; return true }
    cache.frame('a')
    expect(cache.get('x', compute)).toBe(true)
    expect(cache.get('y', compute)).toBe(true)
    // 예산(3ms)을 넘었으므로 z 는 계산하지 않고 false, 다음 프레임에 이어 한다
    expect(cache.get('z', compute)).toBe(false)
    expect(cache.pending()).toBe(true)
    expect(calls).toBe(2)
    cache.frame('a')
    expect(cache.get('x', compute)).toBe(true)
    expect(cache.get('z', compute)).toBe(true)
    expect(calls).toBe(3)
    // 키가 바뀌면 지난 결과는 낡은 것이다. 예산을 넘으면 지난 값을 돌려준다
    cache.frame('b')
    cache.get('x', () => { calls++; t += 5; return false })
    expect(cache.get('z', compute)).toBe(true)
    expect(cache.pending()).toBe(true)
  })
})

describe('occlusionKey', () => {
  it('changes when the camera or an occluder moves and stays when nothing moves', () => {
    const camera = cameraAt(10)
    const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1))
    m.updateMatrixWorld()
    const k0 = occlusionKey(camera, [m])
    expect(occlusionKey(camera, [m])).toBe(k0)
    m.position.x = 0.5
    m.updateMatrixWorld()
    const k1 = occlusionKey(camera, [m])
    expect(k1).not.toBe(k0)
    camera.position.z = 9
    camera.updateMatrixWorld()
    expect(occlusionKey(camera, [m])).not.toBe(k1)
  })
})

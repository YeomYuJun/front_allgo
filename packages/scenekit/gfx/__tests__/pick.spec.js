import { describe, it, expect } from 'vitest'
import * as THREE from 'three'
import { createPicker, toNdc } from '../pick.js'

function plane(z, part) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial())
  m.position.z = z
  m.userData.part = part
  m.updateMatrixWorld()
  return m
}

function camera() {
  const c = new THREE.PerspectiveCamera(40, 1, 0.1, 100)
  c.position.set(0, 0, 5)
  c.lookAt(0, 0, 0)
  c.updateMatrixWorld()
  return c
}

describe('gfx pick', () => {
  it('maps screen px to normalized device coordinates', () => {
    expect(toNdc(50, 50, 100, 100)).toEqual([0, -0])
    expect(toNdc(0, 0, 100, 100)).toEqual([-1, 1])
  })

  it('casts one ray and returns hits nearest first with part and uv', () => {
    const near = plane(1, 'top'), far = plane(0, 'base')
    const p = createPicker()
    p.set([far, near])
    const hits = p.cast(camera(), 50, 50, 100, 100)
    expect(hits.map((h) => h.part)).toEqual(['top', 'base'])
    expect(hits[0].object).toBe(near)
    expect(hits[0].uv[0]).toBeCloseTo(0.5)
    expect(hits[0].distance).toBeCloseTo(4)
    expect(hits[0].point.map((v) => +v.toFixed(4))).toEqual([0, 0, 1])
    expect(p.cast(camera(), 1, 1, 100, 100)).toEqual([])
  })

  it('tells whether something sits between the camera and a point', () => {
    const wall = plane(1, 'top')
    const p = createPicker()
    p.set([wall])
    const cam = camera()
    expect(p.occluded(cam, [0, 0, 0])).toBe(true)
    expect(p.occluded(cam, [0, 0, 2])).toBe(false)
    expect(p.occluded(cam, [0, 0, 0], { skip: wall })).toBe(false)
  })
})

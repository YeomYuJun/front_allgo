import { describe, it, expect } from 'vitest'
import * as THREE from 'three'
import { pictureScale, poseOf, flipV, faceGeometry, createSurface } from '../surfaces.js'

describe('surfaces: pure helpers', () => {
  it('scales a picture by the pixel ratio and keeps the longer side under the cap', () => {
    expect(pictureScale(300, 100)).toEqual({ pr: 2, width: 600, height: 200 })
    const big = pictureScale(3000, 1000, { pixelRatio: 2, max: 4096 })
    expect(big.width).toBe(4096)
    expect(big.pr).toBeCloseTo(4096 / 3000)
    expect(pictureScale(8000, 10, { max: 4096 }).pr).toBe(1)
  })

  it('stands a plate with lay 0 and lays it on the floor with lay 1', () => {
    expect(poseOf({ x: 1, y: 2, offset: 0.5 })).toEqual({ rotationX: -0, position: [1, 2, 0.5] })
    const up = poseOf({ x: 1, y: 2, offset: 0.5, up: true })
    expect(up.rotationX).toBeCloseTo(-Math.PI / 2)
    expect(up.position[1]).toBeCloseTo(2.5)
    expect(up.position[2]).toBeCloseTo(0)
    const half = poseOf({ x: 0, y: 0, offset: 1, lay: 0.5 })
    expect(half.rotationX).toBeCloseTo(-Math.PI / 4)
    expect(half.position[1]).toBeCloseTo(Math.SQRT1_2)
    expect(half.position[2]).toBeCloseTo(Math.SQRT1_2)
  })

  it('flips the v of every uv pair', () => {
    expect(flipV([0, 1, 1, 1, 0, 0, 1, 0])).toEqual([0, 0, 1, 0, 0, 1, 1, 1])
  })

  it('builds a face with flipped uv when asked', () => {
    const a = faceGeometry(2, 1).attributes.uv.array
    const b = faceGeometry(2, 1, { flipY: true }).attributes.uv.array
    for (let i = 1; i < a.length; i += 2) expect(b[i]).toBeCloseTo(1 - a[i])
  })
})

describe('surfaces: createSurface', () => {
  const make = () => createSurface({
    width: 2, height: 1, thickness: 0.1,
    faceMaterial: new THREE.MeshBasicMaterial(), slabMaterial: new THREE.MeshBasicMaterial(), fade: { inkMin: 0.1 },
  })

  it('puts the slab under the face and marks shadow and ink flags', () => {
    const s = make()
    expect(s.slab.position.z).toBeCloseTo(-0.05)
    expect(s.face.userData.ink).toBe(true)
    expect(s.slab.userData.caster).toBe(true)
    expect(s.group.children).toEqual([s.face, s.slab])
  })

  it('reports a pose change only when the pose changes and fades both meshes', () => {
    const s = make()
    expect(s.setPose({ x: 1, y: 0, up: true, opacity: 1 })).toBe(true)
    expect(s.setPose({ x: 1, y: 0, up: true, opacity: 1 })).toBe(false)
    expect(s.group.rotation.x).toBeCloseTo(-Math.PI / 2)
    expect(s.setPose({ x: 1, y: 0, up: true, opacity: 0.05 })).toBe(true)
    expect(s.face.visible).toBe(false)
    expect(s.slab.material.opacity).toBeCloseTo(0.05)
    expect(s.group.visible).toBe(true)
    s.setPose({ x: 1, y: 0, opacity: 0 })
    expect(s.group.visible).toBe(false)
  })

  it('removes itself from its parent on dispose', () => {
    const s = make()
    const scene = new THREE.Scene()
    scene.add(s.group)
    s.dispose()
    expect(scene.children).toHaveLength(0)
  })
})

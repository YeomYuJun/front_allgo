import { describe, it, expect } from 'vitest'
import { shadowFit } from '../lights.js'

const OPTS = { dirStand: [-0.45, 0.65, 1], dirFloor: [-0.42, 1, 0.5], gap: 0.46 }

describe('lights: shadowFit', () => {
  it('puts the sun along the standing direction and the ground behind a standing scene', () => {
    const f = shadowFit({ min: [-2, -1, -0.5], max: [2, 1, 0.5] }, false, OPTS)
    expect(f.center).toEqual([0, 0, 0])
    expect(f.radius).toBeCloseTo(Math.hypot(4, 2, 1) / 2)
    const d = f.sun.map((v) => v / (f.radius * 3))
    expect(Math.hypot(...d)).toBeCloseTo(1)
    expect(d[2]).toBeGreaterThan(d[1])
    expect(f.ground.position[2]).toBeCloseTo(-0.5 - 0.46)
    expect(f.ground.rotation).toEqual([0, 0, 0])
    expect(f.extent).toBeCloseTo(f.radius * 1.35)
    expect(f.near).toBeLessThan(f.far)
  })

  it('lays the ground under a floor scene and lights it from above', () => {
    const f = shadowFit({ min: [-2, -0.2, -1], max: [2, 0.6, 1] }, true, OPTS)
    expect(f.ground.position[1]).toBeCloseTo(-0.2 - 0.46)
    expect(f.ground.rotation[0]).toBeCloseTo(-Math.PI / 2)
    expect(f.sun[1] - f.center[1]).toBeGreaterThan(f.sun[2] - f.center[2])
  })

  it('keeps a minimum radius for a tiny scene', () => {
    expect(shadowFit({ min: [0, 0, 0], max: [0.01, 0.01, 0] }, false, OPTS).radius).toBe(0.5)
  })
})

describe('createLights setDirection', () => {
  it('moves the sun to the new direction at the next fit and asks for a redraw', async () => {
    const THREE = await import('three')
    const { createLights } = await import('../lights.js')
    const scene = new THREE.Scene()
    const lights = createLights({ shadowMap: {} }, scene, { ...OPTS, sky: 0xffffff, groundColor: 0x000000, hemi: 1, sun: 2, shadowSize: 256, shadowBias: 0, normalBias: 0, groundShadow: 0.4 })
    const box = new THREE.Box3(new THREE.Vector3(-1, -1, -1), new THREE.Vector3(1, 1, 1))
    lights.fit(box)
    const before = lights.sun.position.clone()
    expect(lights.dirty()).toBe(false)
    lights.setDirection({ stand: [1, 0.65, 1] })
    expect(lights.dirty()).toBe(true)
    lights.fit(box)
    expect(lights.sun.position.x).toBeGreaterThan(0)
    expect(before.x).toBeLessThan(0)
    lights.dispose()
  })
})

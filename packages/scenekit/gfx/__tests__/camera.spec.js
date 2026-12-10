import { describe, it, expect } from 'vitest'
import * as THREE from 'three'
import { fitDistance, centerOfPoints } from '../camera.js'

const Z = new THREE.Vector3(0, 0, 1)
const O = new THREE.Vector3(0, 0, 0)

describe('fitDistance', () => {
  it('is the distance at which the widest point touches the screen edge', () => {
    // 세로 화각 90도(tan 1), 화면 비 1, 여백 1 이면 옆으로 1 떨어진 점은 거리 1 에서 화면 끝에 닿는다
    expect(fitDistance([[1, 0, 0], [-1, 0, 0]], Z, O, 1, 1, 1)).toBeCloseTo(1)
    expect(fitDistance([[0, 2, 0]], Z, O, 1, 1, 1)).toBeCloseTo(2)
  })

  it('needs more distance for a wider margin, a narrower screen, or points toward the camera', () => {
    const base = fitDistance([[1, 0, 0]], Z, O, 1, 1, 1)
    expect(fitDistance([[1, 0, 0]], Z, O, 1, 1, 1.2)).toBeCloseTo(base * 1.2)
    expect(fitDistance([[1, 0, 0]], Z, O, 1, 0.5, 1)).toBeCloseTo(2)
    expect(fitDistance([[1, 0, 0.5]], Z, O, 1, 1, 1)).toBeCloseTo(1.5)
  })

  it('is measured from the target', () => {
    expect(fitDistance([[3, 0, 0]], Z, new THREE.Vector3(2, 0, 0), 1, 1, 1)).toBeCloseTo(1)
  })
})

describe('centerOfPoints', () => {
  it('is the center of the bounding box', () => {
    expect(centerOfPoints([[0, 0, 0], [2, 4, -6], [1, 1, 1]]).toArray()).toEqual([1, 2, -2.5])
  })
})

describe('createOrbitCamera', () => {
  // 크기와 콜백만 흉내 내는 엔진
  function fakeEngine() {
    const e = { W: 0, H: 0, resizers: [], updaters: [], dirty: 0, camera: null }
    return Object.assign(e, {
      canvas: document.createElement('canvas'),
      size: () => ({ W: e.W, H: e.H }),
      onResize: (fn) => { e.resizers.push(fn); return () => {} },
      onUpdate: (fn) => { e.updaters.push(fn); return () => {} },
      setCamera: (c) => { e.camera = c },
      invalidate: () => { e.dirty++ },
      resize: () => { for (const fn of e.resizers) fn(e.W, e.H) },
      grow(W, H) { e.W = W; e.H = H; e.resize() },
    })
  }

  it('applies a fit requested before the canvas had a size once the size is known', async () => {
    const { createOrbitCamera } = await import('../camera.js')
    const engine = fakeEngine()
    const view = createOrbitCamera(engine, { yaw: -0.62, pitch: 0.3 })
    view.fit({ width: 2, height: 1, yaw: 0, pitch: 0, margin: 1 })
    engine.grow(400, 200)
    const dir = view.camera.position.clone().sub(view.controls.target).normalize()
    expect(dir.x).toBeCloseTo(0)
    expect(dir.y).toBeCloseTo(0)
    expect(dir.z).toBeCloseTo(1)
    view.dispose()
  })

  it('moves closer for a wider field of view and keeps the new fov', async () => {
    const { createOrbitCamera } = await import('../camera.js')
    const engine = fakeEngine()
    engine.W = 400; engine.H = 400
    const view = createOrbitCamera(engine, {})
    view.fit({ width: 2, height: 2, yaw: 0, pitch: 0, margin: 1 })
    const far = view.camera.position.length()
    view.setFov(60)
    expect(view.fov()).toBe(60)
    expect(view.camera.fov).toBe(60)
    expect(view.camera.position.length()).toBeLessThan(far)
    view.dispose()
  })

  it('redraws when the controls report a change', async () => {
    const { createOrbitCamera } = await import('../camera.js')
    const engine = fakeEngine()
    const view = createOrbitCamera(engine, {})
    const before = engine.dirty
    view.controls.dispatchEvent({ type: 'change' })
    expect(engine.dirty).toBe(before + 1)
    view.dispose()
  })
})

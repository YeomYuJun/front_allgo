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

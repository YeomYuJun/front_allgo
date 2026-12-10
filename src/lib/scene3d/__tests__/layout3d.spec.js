import { describe, it, expect } from 'vitest'
import {
  stackLayout, uvToPx, multiply, projectPoint, elementToCanvasMatrix, isProjectable, approach,
  GAP_MIN, GAP_MAX, FRONT_OPACITY, BACK_OPACITY,
} from '../layout3d.js'

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]

/* 원근 투영 행렬(열 우선). 카메라는 원점에서 -z 를 본다 */
function perspective(fovDeg, aspect, near, far) {
  const f = 1 / Math.tan((fovDeg * Math.PI) / 360)
  return [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0]
}

function translate(x, y, z) { return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1] }

function rotateY(rad) {
  const c = Math.cos(rad), s = Math.sin(rad)
  return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]
}

/* 장면 좌표의 점을 mvp 로 캔버스 픽셀로 옮긴다(비교 기준) */
function toCanvas(mvp, [x, y, z], W, H) {
  const cx = mvp[0] * x + mvp[4] * y + mvp[8] * z + mvp[12]
  const cy = mvp[1] * x + mvp[5] * y + mvp[9] * z + mvp[13]
  const cw = mvp[3] * x + mvp[7] * y + mvp[11] * z + mvp[15]
  return [((cx / cw) * 0.5 + 0.5) * W, (1 - ((cy / cw) * 0.5 + 0.5)) * H]
}

describe('stackLayout', () => {
  it('centers the closed stack on z and spaces the layers by the gap', () => {
    const out = stackLayout(3, { size: 2, explode: 0 })
    expect(out.map((l) => l.position[2])).toEqual([-2 * GAP_MIN, 0, 2 * GAP_MIN].map((v) => expect.closeTo(v, 10)))
    const wide = stackLayout(3, { size: 2, explode: 1 })
    expect(wide[2].position[2] - wide[1].position[2]).toBeCloseTo(2 * GAP_MAX, 10)
  })

  it('keeps the front layer in place and moves the others back when exploded', () => {
    const closed = stackLayout(4, { size: 2, explode: 0 })
    const open = stackLayout(4, { size: 2, explode: 1 })
    expect(open[3].position[2]).toBeCloseTo(closed[3].position[2], 10)
    for (let i = 0; i < 3; i++) expect(open[i].position[2]).toBeLessThan(closed[i].position[2])
    expect(open[0].position[2]).toBeLessThan(open[1].position[2])
  })

  it('clamps explode to 0..1', () => {
    expect(stackLayout(2, { explode: 5 })).toEqual(stackLayout(2, { explode: 1 }))
    expect(stackLayout(2, { explode: -1 })).toEqual(stackLayout(2, { explode: 0 }))
  })

  it('keeps the focus layer opaque and fades the layers in front of it more than those behind', () => {
    const out = stackLayout(4, { focus: 1 })
    expect(out.map((l) => l.opacity)).toEqual([BACK_OPACITY, 1, FRONT_OPACITY, FRONT_OPACITY])
  })

  it('leaves every layer opaque without a valid focus', () => {
    expect(stackLayout(3, { focus: 9 }).every((l) => l.opacity === 1)).toBe(true)
    expect(stackLayout(3).every((l) => l.opacity === 1)).toBe(true)
  })

  it('returns an empty list for no layers', () => {
    expect(stackLayout(0)).toEqual([])
  })
})

describe('uvToPx', () => {
  it('flips v so that the top left of the canvas is the origin', () => {
    expect(uvToPx(0, 1, 400, 300)).toEqual([0, 0])
    expect(uvToPx(1, 0, 400, 300)).toEqual([400, 300])
    expect(uvToPx(0.5, 0.5, 400, 300)).toEqual([200, 150])
  })
})

describe('multiply', () => {
  it('applies the right matrix first', () => {
    const m = multiply(translate(10, 0, 0), rotateY(Math.PI / 2))
    // (1, 0, 0) 을 y 축으로 90도 돌리면 (0, 0, -1), 그 뒤 x 로 10
    expect(m[0] * 1 + m[12]).toBeCloseTo(10, 10)
    expect(m[2] * 1 + m[14]).toBeCloseTo(-1, 10)
  })

  it('keeps a matrix unchanged when multiplied by the identity', () => {
    const t = translate(1, 2, 3)
    expect(multiply(IDENTITY, t)).toEqual(t)
    expect(multiply(t, IDENTITY)).toEqual(t)
  })
})

describe('elementToCanvasMatrix', () => {
  const W = 1200, H = 800
  const planeW = 2, planeH = 1.5, elW = 480, elH = 360
  const model = multiply(translate(0.7, -0.2, -5), rotateY(-0.6))
  const mvp = multiply(perspective(40, W / H, 0.1, 100), model)
  const m = elementToCanvasMatrix({ mvp, planeW, planeH, elW, elH, canvasW: W, canvasH: H })

  it('maps the element corners onto the projected corners of the plane', () => {
    const corners = [
      [[0, 0], [-planeW / 2, planeH / 2, 0]],
      [[elW, 0], [planeW / 2, planeH / 2, 0]],
      [[0, elH], [-planeW / 2, -planeH / 2, 0]],
      [[elW, elH], [planeW / 2, -planeH / 2, 0]],
    ]
    for (const [[ex, ey], world] of corners) {
      const got = projectPoint(m, ex, ey)
      const want = toCanvas(mvp, world, W, H)
      expect(got[0]).toBeCloseTo(want[0], 6)
      expect(got[1]).toBeCloseTo(want[1], 6)
    }
  })

  it('maps an inner point with the perspective of the plane, not linearly between the corners', () => {
    const got = projectPoint(m, elW * 0.25, elH * 0.5)
    const want = toCanvas(mvp, [-planeW / 4, 0, 0], W, H)
    expect(got[0]).toBeCloseTo(want[0], 6)
    expect(got[1]).toBeCloseTo(want[1], 6)
  })

  it('keeps z of the element plane at 0', () => {
    expect([m[2], m[6], m[10], m[14]]).toEqual([0, 0, 1, 0])
  })

  it('reports a plane behind the camera as not projectable', () => {
    const behind = multiply(perspective(40, W / H, 0.1, 100), translate(0, 0, 5))
    const mb = elementToCanvasMatrix({ mvp: behind, planeW, planeH, elW, elH, canvasW: W, canvasH: H })
    expect(isProjectable(mb, elW, elH)).toBe(false)
    expect(isProjectable(m, elW, elH)).toBe(true)
  })
})

describe('approach', () => {
  it('moves toward the target and never passes it', () => {
    const a = approach(0, 10, 0.05)
    expect(a).toBeGreaterThan(0)
    expect(a).toBeLessThan(10)
    expect(approach(0, 10, 100)).toBeCloseTo(10, 6)
    expect(approach(3, 3, 0.1)).toBe(3)
  })

  it('does not move when no time has passed', () => {
    expect(approach(2, 10, 0)).toBe(2)
  })
})

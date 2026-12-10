import { describe, it, expect } from 'vitest'
import { orbitOf, dirOf, clampOrbit, viewAngles, readableOrbit, READ_LIMIT, READ_AIM } from '../motion.js'

const deg = (r) => (r * 180) / Math.PI
const STAND = [0, 0, 1], LIE = [0, 1, 0]

describe('orbit angles', () => {
  it('round-trips a direction and clamps to limits', () => {
    const [t, p] = orbitOf(dirOf([0.4, 1.1]))
    expect(t).toBeCloseTo(0.4)
    expect(p).toBeCloseTo(1.1)
    expect(clampOrbit(2, 0.1, { maxTheta: 1.25, minPhi: 0.3 })).toEqual([1.25, 0.3])
    // 정면(방위각 0, 극각 90도)에서 선 판은 0도, 누운 판은 90도
    const [a, b] = viewAngles([STAND, LIE], 0, Math.PI / 2)
    expect(a).toBeCloseTo(0)
    expect(deg(b)).toBeCloseTo(90)
  })
})

describe('readableOrbit', () => {
  const limits = { minTheta: -1.25, maxTheta: 1.25, minPhi: 0.3, maxPhi: Math.PI - 0.3 }

  it('leaves the view alone when most plates are within 60 degrees', () => {
    expect(readableOrbit([STAND, STAND], 0.5, 1.3, limits)).toBeNull()
  })

  it('turns back to the nearest angle where most plates are within 58 degrees', () => {
    const got = readableOrbit([STAND, STAND, LIE], 1.25, 1.4, limits)
    expect(got).not.toBeNull()
    const angles = viewAngles([STAND], got[0], got[1])
    expect(angles[0]).toBeLessThanOrEqual(READ_AIM + 1e-9)
    // 지금 각에서 가장 가까운 쪽: 방위각만 조금 줄이고 극각은 거의 그대로
    expect(got[0]).toBeLessThan(1.25)
    expect(Math.abs(got[1] - 1.4)).toBeLessThan(0.15)
    expect(viewAngles([STAND], 1.25, 1.4)[0]).toBeGreaterThan(READ_LIMIT)
  })

  it('tilts down toward lying plates seen edge on', () => {
    const got = readableOrbit([LIE, LIE], 0, Math.PI / 2 - 0.05, limits)
    expect(got).not.toBeNull()
    expect(viewAngles([LIE], got[0], got[1])[0]).toBeLessThanOrEqual(READ_AIM + 1e-9)
  })
})

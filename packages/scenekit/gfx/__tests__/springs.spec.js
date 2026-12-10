import { describe, it, expect } from 'vitest'
import { stepSpring, advanceSpring, createVectorSpring } from '../springs.js'

describe('springs', () => {
  it('critically damped spring reaches the goal without overshoot and snaps at rest', () => {
    const s = { x: 0, v: 0 }
    let peak = 0, moving = true, t = 0
    while (moving && t < 5) { moving = advanceSpring(s, 1, 1 / 60, 13, 1); peak = Math.max(peak, s.x); t += 1 / 60 }
    expect(moving).toBe(false)
    expect(s.x).toBe(1)
    expect(s.v).toBe(0)
    expect(peak).toBeLessThanOrEqual(1 + 1e-6)
  })

  it('underdamped spring overshoots', () => {
    const s = { x: 0, v: 0 }
    let peak = 0
    for (let i = 0; i < 2400; i++) { stepSpring(s, 1, 1 / 240, 17.5, 0.74); peak = Math.max(peak, s.x) }
    expect(peak).toBeGreaterThan(1.01)
    expect(s.x).toBeCloseTo(1, 3)
  })

  it('vector spring moves every component and snaps', () => {
    const v = createVectorSpring([0, 10], { w: 13, zeta: 1 })
    v.set([1, 0])
    let moving = true
    for (let i = 0; i < 300 && moving; i++) moving = v.step(1 / 60)
    expect(moving).toBe(false)
    expect(v.value).toEqual([1, 0])
    v.snap([5, 5])
    expect(v.value).toEqual([5, 5])
  })
})

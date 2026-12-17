import { describe, it, expect } from 'vitest'
import { refill, spawn, outOfBounds } from '../flowField.js'

describe('flowField lib', () => {
  it('spawn is within field bounds', () => {
    for (let i = 0; i < 20; i++) {
      const [x, y] = spawn(100)
      expect(x).toBeGreaterThanOrEqual(0)
      expect(x).toBeLessThanOrEqual(100)
      expect(y).toBeGreaterThanOrEqual(0)
      expect(y).toBeLessThanOrEqual(100)
    }
  })

  it('outOfBounds detects points outside the field', () => {
    expect(outOfBounds(-1, 50, 100)).toBe(true)
    expect(outOfBounds(50, 101, 100)).toBe(true)
    expect(outOfBounds(50, 50, 100)).toBe(false)
  })

  it('refill moves every particle that left and only a share of a crowd', () => {
    const crowd = Array.from({ length: 98 }, () => [10, 10]), particles = [...crowd, [-5, 50], [151, 50]]
    const { particles: next, fresh } = refill(particles, 150, 100, 0.1), gone = refill(particles, 150, 100, 0)
    expect(gone.fresh).toEqual([98, 99])
    expect(fresh).toHaveLength(12)
    for (const [x, y] of next) expect(outOfBounds(x, y, 150, 100)).toBe(false)
    particles.forEach((p, i) => { if (!fresh.includes(i)) expect(next[i]).toBe(p) })
  })
})

import { describe, it, expect } from 'vitest'
import { randomSites } from '../voronoi.js'

describe('voronoi lib', () => {
  it('randomSites makes n points within [0,1]', () => {
    const s = randomSites(12)
    expect(s.length).toBe(12)
    for (const [x, y] of s) {
      expect(x).toBeGreaterThanOrEqual(0)
      expect(x).toBeLessThanOrEqual(1)
      expect(y).toBeGreaterThanOrEqual(0)
      expect(y).toBeLessThanOrEqual(1)
    }
  })
})

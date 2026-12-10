import { describe, it, expect } from 'vitest'
import { aces, preToneMapped } from '../post.js'

describe('post: tone mapping', () => {
  it('maps black to black and compresses bright values below 1', () => {
    expect(aces([0, 0, 0]).every((v) => Math.abs(v) < 1e-3)).toBe(true)
    const w = aces([4, 4, 4])
    expect(w.every((v) => v > 0.9 && v <= 1)).toBe(true)
  })

  it('finds the clear color that comes out as the page background after tone mapping', () => {
    const want = [0.0052, 0.0075, 0.0127]
    const got = aces(preToneMapped(want))
    got.forEach((v, i) => expect(v).toBeCloseTo(want[i], 4))
  })
})

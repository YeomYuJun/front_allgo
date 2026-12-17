import { describe, it, expect } from 'vitest'
import { fitCells, mix } from '../flat/cells.js'
import { pointsFrom } from '../flat/picture.js'

describe('flat cells', () => {
  it('finds the cell under the pointer and nothing outside the grid', () => {
    for (const [w, h, dpr] of [[1200, 784, 1.5], [1200, 540, 1], [358, 388, 3]]) {
      const at = fitCells(24, 16, w, h, dpr)
      for (const u of [0, 23, 200, 383]) expect(at.at(...at.mid(u))).toBe(u)
      expect(at.at(at.x0 - 1, at.y0 + 1)).toBe(-1)
      expect(at.at(at.x0 + at.k * 24 + 1, at.y0 + 1)).toBe(-1)
    }
  })

  it('keeps cell edges on device pixels and inside the stage', () => {
    for (const cols of [12, 24, 48]) {
      const rows = Math.max(8, Math.round(cols * 2 / 3)), at = fitCells(cols, rows, 1200, 777, 1.5)
      for (const v of [at.k, at.gap, at.x0, at.y0]) expect(v * 1.5).toBeCloseTo(Math.round(v * 1.5), 6)
      expect(at.y0 + at.k * rows).toBeLessThan(777)
    }
  })

  it('mixes colors', () => expect(mix('#000000', '#ffffff', 0.5)).toBe('rgb(128 128 128)'))
})

it('without a 2D canvas every point is hidden', () => {
  const { data, share } = pointsFrom(10, 100, 50, () => {})
  expect(share).toBe(0)
  for (let i = 0; i < 10; i++) expect(data[i * 5 + 3]).toBeLessThan(0)
})

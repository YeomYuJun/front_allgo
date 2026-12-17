import { describe, it, expect } from 'vitest'
import { fitCells, mix } from '../flat/cells.js'
import { fitLanes, pickTask } from '../flat/greedy.js'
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

it('a task bar is held by its middle or by either end', () => {
  const at = fitLanes(2, 1200, 784, 1.5), plan = { tasks: [{ s: 10, e: 40 }, { s: 50, e: 60 }], lanes: [1, 0] }
  const y = (row) => at.y0 + (row + 0.5) * at.step, grab = (t, row) => pickTask(at, at.x(t), y(row), plan)
  expect(grab(25, 1)).toEqual({ i: 0, part: 'm' })
  expect(grab(10, 1)).toEqual({ i: 0, part: 's' })
  expect(grab(60, 0)).toEqual({ i: 1, part: 'e' })
  expect(grab(25, 0)).toBe(null)
  expect(at.time(at.x(37))).toBeCloseTo(37, 0)
})

it('without a 2D canvas every point is hidden', () => {
  const { data, share } = pointsFrom(10, 100, 50, () => {})
  expect(share).toBe(0)
  for (let i = 0; i < 10; i++) expect(data[i * 5 + 3]).toBeLessThan(0)
})

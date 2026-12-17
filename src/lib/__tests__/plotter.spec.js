import { describe, it, expect } from 'vitest'
import { FUNCTIONS } from '../plotter.js'
import APP_CARDS from '../../content/applications/plotter.js'

describe('plotter lib', () => {
  it('FUNCTIONS keys match the BE catalog', () => {
    expect(FUNCTIONS.map((f) => f.value)).toEqual(['bowl', 'saddle', 'monkey', 'gaussian', 'ripple', 'rosenbrock'])
    expect(FUNCTIONS.every((f) => f.label && f.eq)).toBe(true)
  })

  it('every case sets the same full set of values so nothing is left over from the previous one', () => {
    const keys = ['criticalOn', 'fn', 'heightColorOn', 'learningRate', 'maxIterations', 'range', 'startX', 'startY']
    for (const c of APP_CARDS) {
      expect(Object.keys(c.preset).sort()).toEqual(keys)
      expect(Math.abs(c.preset.startX)).toBeLessThanOrEqual(c.preset.range)
      expect(Math.abs(c.preset.startY)).toBeLessThanOrEqual(c.preset.range)
    }
  })
})

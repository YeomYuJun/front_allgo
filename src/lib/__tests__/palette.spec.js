import { describe, it, expect, afterEach } from 'vitest'
import { BY, PALETTE, PALETTES, applyPalette, colorsOf, rgb01 } from '../palette.js'

afterEach(() => { for (const k in BY) delete BY[k]; applyPalette() })

describe('palette', () => {
  it('uses the site color unless a lab has its own', () => {
    expect(colorsOf('bfs')).toBe(PALETTES[PALETTE])
    BY.bfs = 'cyan'
    expect(colorsOf('bfs')).toBe(PALETTES.cyan)
    expect(colorsOf('dfs')).toBe(PALETTES[PALETTE])
  })

  it('writes the css variables and reports whether they changed', () => {
    applyPalette()
    expect(applyPalette('bfs')).toBe(false)
    BY.bfs = 'amber'
    expect(applyPalette('bfs')).toBe(true)
    expect(document.documentElement.style.getPropertyValue('--acc')).toBe(PALETTES.amber.acc)
  })

  it('rgb01 splits a hex color into 0..1 channels', () => {
    expect(rgb01('#ff0080')).toEqual([1, 0, 128 / 255])
  })
})

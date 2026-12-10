import { describe, it, expect } from 'vitest'
import { screenItems } from '../screenText.js'
import { airTexts } from '../solids.js'
import { labelBox } from '../../../gfx/labels.js'

const base = { size: 12, weight: 500, align: 'center', color: '#fff', halo: '#000', opacity: 1, self: null }

describe('screenItems', () => {
  const labels = [
    { ...base, id: 'v', at: [0, 0, 0], text: '7', role: 'value', radius: 0.14, self: {} },
    { ...base, id: 'n', at: [0, 0, 0], text: 'a', role: 'name', radius: 0.14 },
    { ...base, id: 'w', at: [0, 0, 0], text: '3', role: 'value', radius: 0 },
  ]

  it('shows names only when a cell side is large on screen', () => {
    // 공 지름 28px(장면) x 배율
    expect(screenItems(labels, () => 1, 0.01).map((i) => i.id)).toEqual(['v', 'n', 'w'])
    expect(screenItems(labels, () => 0.4, 0.01).map((i) => i.id)).toEqual(['v', 'w'])
    expect(screenItems(labels, () => 0.2, 0.01).map((i) => i.id)).toEqual([])
  })

  it('scales the size within bounds and orders solid values first', () => {
    const [v, n, w] = screenItems(labels, () => 1, 0.01)
    expect(v.priority).toBeGreaterThan(n.priority)
    expect(n.priority).toBeGreaterThan(w.priority)
    expect(screenItems(labels, () => 5, 0.01)[0].size).toBeCloseTo(12 * 1.6)
    expect(screenItems(labels, () => 0.5, 0.01)[0].size).toBeCloseTo(12 * 0.85)
  })
})

describe('airTexts', () => {
  it('picks lifted text that does not sit on a raised cell', () => {
    const cell = { key: '0:cell:0', kind: 'rect', x: 0, y: 0, w: 40, h: 40, lift: 20 }
    const onCell = { key: '0:val:0', kind: 'text', x: 20, y: 20, text: '5', lift: 20.5 }
    const axis = { key: '0:znum:2', kind: 'text', x: 100, y: 100, text: '2', lift: 30 }
    const flat = { key: '0:title:0', kind: 'text', x: 0, y: -10, text: 't' }
    const bb = { key: '0:label:0', kind: 'text', x: 100, y: 100, text: 'a', lift: 10, billboard: true }
    const got = airTexts([cell, onCell, axis, flat, bb])
    expect([...got].map((n) => n.key)).toEqual(['0:znum:2'])
  })
})

describe('labelBox align', () => {
  it('writes left aligned text to the right of the point', () => {
    const it = { x: 100, y: 50, w: 24, h: 14 }
    expect(labelBox({ ...it, align: 'left' }).x0).toBe(98)
    expect(labelBox({ ...it, align: 'right' }).x1).toBe(102)
    expect(labelBox(it).cx).toBe(100)
  })
})

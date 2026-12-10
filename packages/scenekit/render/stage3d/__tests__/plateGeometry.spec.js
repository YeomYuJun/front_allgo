import { describe, it, expect } from 'vitest'
import { buildTops, buildWalls, clearPieceCache } from '../plateGeometry.js'

const box = { x: 0, y: 0, w: 200, h: 100 }
const cells = [
  { key: '0:c:0', kind: 'rect', x: 10, y: 10, w: 30, h: 30, lift: 20, fill: 'cell' },
  { key: '0:c:1', kind: 'rect', x: 50, y: 10, w: 30, h: 30, lift: 20, fill: 'st:active', tag: 'active', flash: 0.5 },
]

describe('block piece cache', () => {
  it('gives the same caps and walls when the pieces come from the cache', () => {
    clearPieceCache()
    const t1 = buildTops(cells, box, 0.01, 1), w1 = buildWalls(cells, box, 0.01, 1)
    const t2 = buildTops(cells, box, 0.01, 1), w2 = buildWalls(cells, box, 0.01, 1)
    expect(t2.caps).toEqual(t1.caps)
    expect(w2).toEqual(w1)
    // 두 칸은 치수가 같으므로 정점 수가 같고, 번호는 칸마다 앞 정점 수만큼 밀린다
    expect(t1.caps.position.length % 2).toBe(0)
    expect(Math.max(...t1.caps.index)).toBe(t1.caps.position.length / 3 - 1)
    // 정점마다 flash 는 그 칸의 값이다
    expect(t1.caps.flash.slice(-1)[0]).toBe(0.5)
  })
})

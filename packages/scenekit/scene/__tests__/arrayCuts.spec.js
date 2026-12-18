import { describe, it, expect } from 'vitest'
import { getComponent, makeReader, makeEnv } from '../registry.js'
import { checkScene } from '../node.js'
import { checkComposition } from '../compose.js'
import { dropPath } from '../../render/model.js'

const store = (obj) => new Map(Object.entries(obj).map(([k, [kind, value]]) => [k, { kind, value }]))
const BOX = { x: 0, y: 0, w: 400, h: 300 }
const array = getComponent('array')

describe('array cuts and pointed cells', () => {
  const read = makeReader(store({ q: ['list', ['a', 'b', 'c', 'd']], k: ['scalar', 2], end: ['scalar', 4] }))

  it('draws a boundary line between cell k-1 and cell k', () => {
    const p = array.fromValues('q', { cuts: [{ name: 'k', at: 'k' }, { name: 'end', at: 'end' }] }, read)
    expect(p.cuts.map((c) => c.at)).toEqual([2, 4])
    const nodes = array.build(p, BOX, makeEnv(0))
    expect(checkScene(nodes)).toEqual([])
    const cells = nodes.filter((n) => n.key.includes(':cell:'))
    const bar = nodes.find((n) => n.key === '0:cut:k')
    // 선은 2번 칸의 왼쪽 끝 근처에 있다
    expect(Math.abs(bar.x1 - cells[2].x)).toBeLessThan(2)
    expect(nodes.find((n) => n.key === '0:cutname:k').text).toBe('k')
  })

  it('skips a cut whose index is not recorded yet only on the replay screen', () => {
    expect(array.fromValues('q', { cuts: [{ name: 'm', at: 'm' }] }, read, { lenient: true }).cuts).toEqual([])
    expect(array.fromValues('q', { cuts: [{ name: 'm', at: 'm' }] }, read).error.code).toBe('BIND_MISSING')
  })

  it('accepts cuts in a scene line', () => {
    expect(checkComposition(["kit.array('q', { cuts: [{ name: 'k', at: 'k' }] })"], { recNames: new Set(['q', 'k']) }).violations).toEqual([])
  })

  it('fills the cell a pointer reads', () => {
    const p = array.fromValues('q', { pointers: [{ name: 'k', at: 'k' }] }, read)
    const cell = array.build(p, BOX, makeEnv(0)).find((n) => n.key === '0:cell:2')
    expect(cell.fill).toBe('st:compare')
  })

  it('drops option entries that use a missing path', () => {
    const opts = { title: 'pa', pointers: [{ name: 'k', at: 'k' }, { name: 'i', at: 'i' }], labels: 'k', marks: [{ tag: 'done', at: ['k', 'c'] }] }
    expect(dropPath(opts, 'k')).toEqual({ title: 'pa', pointers: [{ name: 'i', at: 'i' }], marks: [] })
    expect(dropPath(opts, 'zz')).toBe(opts)
  })
})

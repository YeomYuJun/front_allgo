import { describe, it, expect } from 'vitest'
import { createAutomataBoard } from '../flat/automata.js'
import { createBezierPicture } from '../flat/bezier.js'
import { createFlow } from '../flat/flow.js'
import { REGIONS, paintRegion, regionBox } from '../flat/montecarlo.js'
import { DIST, paintVoronoi, regionsOf } from '../flat/voronoi.js'
import { PRESETS } from '../../lib/bezier.js'

/* 부른 함수와 인자를 적어 두는 가짜 2D 컨텍스트 */
function recorder() {
  const calls = []
  const c = new Proxy({}, {
    get: (o, name) => (name in o ? o[name] : name === 'calls' ? calls : (...a) => { calls.push([name, ...a]) }),
    set: (o, name, v) => { o[name] = v; return true },
  })
  return c
}
const named = (c, name) => c.calls.filter(([n]) => n === name)

describe('monte carlo region', () => {
  it('every border line lies on the edge of its region', () => {
    for (const { inside, edge } of Object.values(REGIONS)) for (const list of edge) for (let i = 1; i < list.length; i += 5) {
      const x = list[i - 1][0] * 0.7 + list[i][0] * 0.3, y = list[i - 1][1] * 0.7 + list[i][1] * 0.3
      expect(new Set([[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => inside(x + a * 0.02, y + b * 0.02))).size).toBe(2)
    }
  })

  it('draws only the samples shown so far, inside the box', () => {
    const samples = Array.from({ length: 40 }, (_, i) => ({ x: -2 + i / 10, y: 1, inside: i % 2 === 0 })), c = recorder(), b = regionBox('square', 1200, 780)
    paintRegion(c, 1200, 780, 'square', samples, 10)
    const dots = named(c, 'arc')
    expect(dots).toHaveLength(20)
    for (const [, x, y] of dots) { expect(x).toBeGreaterThanOrEqual(b.x); expect(y).toBeCloseTo(b.y + b.h / 4, 6) }
  })
})

it('automata board tells born cells from surviving ones and finds the cell under the pointer', () => {
  const board = createAutomataBoard(2, 2), c = recorder()
  board.set([[true, true], [false, false]])
  board.next([[true, false], [true, false]])
  expect([...board.state]).toEqual([1, 0, 2, 0])
  expect(board.pick(10, 10)).toBe(null)
  board.paint(c, 1200, 780, null)
  const [, x, y, side] = named(c, 'fillRect')[3]
  expect(board.pick(x + side / 2, y + side / 2)).toEqual({ row: 1, col: 1 })
})

describe('voronoi regions', () => {
  const g = 40, sites = [[0.2, 0.5], [0.7, 0.3], [0.6, 0.8]]

  it('borders are at equal distance from the two nearest sites and areas fill the square', () => {
    for (const metric of ['euclid', 'manhattan']) {
      const dist = DIST[metric], near = (x, y) => sites.reduce((m, s, i) => (dist(x, y, s) < dist(x, y, sites[m]) ? i : m), 0)
      const owner = Array.from({ length: g }, (_, r) => Array.from({ length: g }, (_, c) => near((c + 0.5) / g, (r + 0.5) / g)))
      const { lines, areas } = regionsOf(owner, sites, metric)
      for (const [[x, y]] of lines) { const d = sites.map((s) => dist(x, y, s)).sort((a, b) => a - b); expect(d[1] - d[0]).toBeLessThan(0.01) }
      const size = (loop) => Math.abs(loop.reduce((s, [x, y], i) => { const [u, v] = loop[(i + 1) % loop.length]; return s + x * v - u * y }, 0)) / 2
      expect(areas.every((a) => a.length === 1)).toBe(true)
      expect(areas.flat().reduce((s, loop) => s + size(loop), 0)).toBeCloseTo(1, 3)
    }
  })

  it('draws only the box when there are no sites', () => {
    const c = recorder()
    paintVoronoi(c, 1200, 780, { result: null, sites: [], edges: null, held: -1, cursor: null })
    expect(named(c, 'strokeRect')).toHaveLength(1)
    expect(named(c, 'lineTo')).toHaveLength(0)
  })
})

it('flow does not draw a line between the old and the new place of a respawned particle', () => {
  const flow = createFlow(), c = recorder()
  flow.reset([[10, 50]])
  flow.push([[10.6, 50]])
  flow.push([[90, 50]], [0])
  flow.push([[90.6, 50]])
  flow.finish()
  flow.paint(c, 1500, 1000, { trails: true, wind: null })
  const drawn = c.calls.filter(([n]) => n === 'moveTo' || n === 'lineTo')
  expect(named(c, 'lineTo').length).toBeGreaterThan(0)
  drawn.forEach(([n, x], i) => { if (n === 'lineTo') expect(Math.abs(x - drawn[i - 1][1])).toBeLessThan(10) })
})

it('bezier picture turns a screen position back into a control point and grabs the nearest one', () => {
  const picture = createBezierPicture(), c = recorder(), points = PRESETS[3]
  expect(picture.pick(points, 0, 0)).toBe(-1)
  picture.paint(c, 1200, 780, { curve: null, points, t: 0.5, poly: false, cast: false, picked: -1 })
  const [, x, y] = named(c, 'arc')[2] // 곡선 위의 점 다음이 제어점이다
  const [u, v] = picture.toPoint(x, y)
  expect(u).toBeCloseTo(points[1][0], 6)
  expect(v).toBeCloseTo(points[1][1], 6)
  expect(picture.pick(points, x + 5, y)).toBe(1)
  expect(picture.toPoint(-999, 9999)).toEqual([0, 1])
})

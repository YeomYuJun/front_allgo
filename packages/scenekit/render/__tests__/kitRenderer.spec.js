import { describe, it, expect } from 'vitest'
import { createKitRenderer, createAutoRenderer, rendererSetting, pickRenderer, linesOf } from '../kitRenderer.js'
import { boundsOf, countOutside, countTextOverlaps, countTextShapeOverlaps, segmentHitsBox, sceneMetrics, glyphBox } from '../metrics.js'
import { checkScene } from '../../scene/node.js'
import { usedExtents, TRIM_MIN_SIZE } from '../model.js'
import { createReplay } from '../../trace/replay.js'

// 그리기 호출을 받아 두기만 하는 2D 컨텍스트
function fakeCtx() {
  const noop = () => {}
  return new Proxy({ measureText: (t) => ({ width: String(t).length * 7 }) }, {
    get: (o, k) => (k in o ? o[k] : noop),
    set: (o, k, v) => { o[k] = v; return true },
  })
}

const LEGACY = {
  meta: { views: [{ id: 'data', type: 'array1d', size: 3 }, { id: 'st', type: 'stack' }, { id: 'vars', type: 'scalars' }, { id: 'log', type: 'log' }], categories: ['stack'] },
  frames: [
    { op: 'group', args: { ops: [{ op: 'array1d.set', args: { v: 'data', at: 0, value: 4 } }, { op: 'array1d.set', args: { v: 'data', at: 1, value: 7 } }] }, line: 3 },
    { op: 'stack.push', args: { v: 'st', value: 4 }, line: 5 },
    { op: 'scalars.set', args: { v: 'vars', name: 'sum', value: 4 }, line: 6 },
    { op: 'array1d.mark', args: { v: 'data', at: 1, tag: 'active' }, line: 7 },
    { op: 'log.say', args: { v: 'log', text: 'pushed' }, line: 8 },
  ],
}

const KIT = {
  meta: { views: [], names: [{ name: 'a', kind: 'list' }, { name: 'i', kind: 'scalar' }, { name: 'msg', kind: 'scalar' }] },
  frames: [
    { op: 'rec', args: { set: { a: [3, 1, 2] } }, line: 2 },
    { op: 'rec', args: { set: { i: 0, msg: 'start' } }, line: 4 },
    { op: 'rec', args: { set: { a: { p: [[0, 1], [1, 3]] }, i: 1 } }, line: 9 },
  ],
}
const COMPOSITION = { scene: ["kit.array('a', { marks: [{ tag: 'active', at: 'i' }] })", "kit.vars(['i'])", "kit.text('msg')"], notShown: [] }

const view = (env, head, input = null) => ({ meta: env.meta, frames: env.frames, head, phase: 'run', W: 800, H: 480, input, speed: 4, playing: false })

describe('renderer settings', () => {
  it('lets the query override the env value only when allowed', () => {
    expect(rendererSetting(undefined, '')).toBe('legacy')
    expect(rendererSetting('kit', '')).toBe('kit')
    expect(rendererSetting('legacy', '?renderer=kit')).toBe('kit')
    expect(rendererSetting('legacy', '?renderer=kit', false)).toBe('legacy')
    expect(rendererSetting('weird', '?renderer=nope')).toBe('legacy')
  })

  it('always uses the kit renderer for kit records', () => {
    expect(pickRenderer({ record: 'kit' }, 'legacy')).toBe('kit')
    expect(pickRenderer({ record: 'verbs' }, 'kit')).toBe('kit')
    expect(pickRenderer(null, 'legacy')).toBe('legacy')
  })
})

describe('kit renderer on a legacy envelope', () => {
  it('builds a default composition from meta.views in arrangeViews order without the log view', () => {
    expect(linesOf(LEGACY.meta, null).map((l) => l.comp.name)).toEqual(['stack', 'array', 'vars'])
  })

  it('draws valid scenes, keeps the stat fields and reports the source line on hit', () => {
    const r = createKitRenderer()
    const ctx = fakeCtx()
    for (let k = 0; k <= LEGACY.frames.length; k++) {
      r.draw(ctx, view(LEGACY, k))
      expect(checkScene(r.sceneAt(k))).toEqual([])
    }
    const s = r.stat(view(LEGACY, 5))
    expect(Object.keys(s).sort()).toEqual(['changes', 'frame', 'legend', 'line', 'log', 'note', 'op', 'phase', 'total', 'unverifiedViews', 'values', 'why'].sort())
    expect(s.values).toEqual([{ name: 'sum', value: '4' }])
    expect(s.log).toBe('pushed')
    expect(s.legend).toEqual(['active'])
    const cell = r.sceneAt(5).find((n) => n.src && n.src.view === 'data' && n.src.at === 1)
    expect(r.hit(...r.toCanvas(cell.x + cell.w / 2, cell.y + cell.h / 2))).toEqual({ view: 'data', at: 1, line: 7 })
  })

  it('shows a placeholder before a view has a value', () => {
    const r = createKitRenderer()
    r.draw(fakeCtx(), view(LEGACY, 0))
    expect(r.sceneAt(0).some((n) => n.key.endsWith(':empty:0'))).toBe(true)
  })
})

describe('kit renderer on a kit envelope', () => {
  const input = { record: 'kit', composition: COMPOSITION }

  it('binds composition lines to recorded values and finds the recording line', () => {
    const r = createKitRenderer()
    r.draw(fakeCtx(), view(KIT, 0, input))
    expect(r.sceneAt(0).filter((n) => n.key.endsWith(':empty:0')).length).toBeGreaterThan(0)
    r.draw(fakeCtx(), view(KIT, 3, input))
    const nodes = r.sceneAt(3)
    expect(checkScene(nodes)).toEqual([])
    const cell = nodes.find((n) => n.key === '0:cell:1')
    expect(cell).toMatchObject({ text: '3', tag: 'active', src: { name: 'a', at: 1 } })
    expect(r.hit(...r.toCanvas(cell.x + 2, cell.y + 2))).toEqual({ name: 'a', at: 1, line: 9 })
    const s = r.stat(view(KIT, 3, input))
    expect(s.values).toEqual([{ name: 'i', value: '1' }])
    expect(s.log).toBe('start')
  })

  it('the auto renderer switches by record and setting', () => {
    const auto = createAutoRenderer('legacy')
    auto.draw(fakeCtx(), view(LEGACY, 2))
    expect(auto.current()).toBe('legacy')
    expect(auto.sceneAt(2)).toBeNull()
    auto.draw(fakeCtx(), view(KIT, 2, input))
    expect(auto.current()).toBe('kit')
    expect(auto.sceneAt(2).length).toBeGreaterThan(0)
  })
})

describe('kit renderer fit', () => {
  // 처음 두 프레임에는 dp 가 아직 기록되지 않아 제목과 빈 안내만 그려진다
  const ONE = {
    meta: { views: [], names: [{ name: 'dp', kind: 'list' }, { name: 'i', kind: 'scalar' }] },
    frames: [
      { op: 'rec', args: { set: { i: 0 } }, line: 2 },
      { op: 'rec', args: { set: { dp: [4, 0, 0, 0, 0, 0] } }, line: 3 },
      { op: 'rec', args: { set: { dp: { p: [[1, 5]] }, i: 1 } }, line: 6 },
      { op: 'rec', args: { set: { dp: { p: [[2, 9]] }, i: 2 } }, line: 6 },
    ],
  }
  const oneInput = { record: 'kit', composition: { scene: ["kit.array('dp', { title: 'dp[i]', pointers: [{ name: 'i', at: 'i' }] })"], notShown: [] } }
  const PAIR = {
    meta: { views: [{ id: 'dp', type: 'array1d', size: 6, title: 'dp[i]' }, { id: 'v', type: 'scalars', title: 'variables' }] },
    frames: [
      { op: 'array1d.set', args: { v: 'dp', at: 0, value: 4 }, line: 3 },
      { op: 'scalars.set', args: { v: 'v', name: 'best', value: 4 }, line: 5 },
      { op: 'array1d.set', args: { v: 'dp', at: 1, value: 7 }, line: 6 },
    ],
  }
  const sized = (env, head, W, H, input = null) => ({ ...view(env, head, input), W, H })

  // 프레임 k 를 그린 뒤 노드들이 캔버스에서 차지한 가로 범위 [왼쪽, 오른쪽]
  function spanOn(r, nodes) {
    let lo = Infinity, hi = -Infinity
    for (const n of nodes) {
      const b = boundsOf(n)
      if (!b) continue
      lo = Math.min(lo, r.toCanvas(b.x, 0)[0]); hi = Math.max(hi, r.toCanvas(b.x + b.w, 0)[0])
    }
    return [lo, hi]
  }

  it('centers a single array on the canvas with the same transform on every frame', () => {
    for (const [W, H] of [[633, 480], [1067, 680]]) {
      const r = createKitRenderer()
      const origins = []
      for (let k = 0; k <= ONE.frames.length; k++) {
        r.draw(fakeCtx(), sized(ONE, k, W, H, oneInput))
        origins.push(r.toCanvas(0, 0).join(','))
        const [lo, hi] = spanOn(r, r.sceneAt(k))
        expect(lo).toBeGreaterThanOrEqual(0)
        expect(hi).toBeLessThanOrEqual(W)
        expect(Math.abs(lo - (W - hi))).toBeLessThanOrEqual(1)
      }
      expect(new Set(origins).size).toBe(1)
      const [lo, hi] = spanOn(r, r.sceneAt(ONE.frames.length).filter((n) => n.key.startsWith('0:cell:')))
      expect(Math.abs(lo - (W - hi))).toBeLessThanOrEqual(1)
      // 칸 6개(각 60)가 FIT_MAX 배로 커진다
      expect(hi - lo).toBeGreaterThan(530)
    }
  })

  it('centers an array and a variables list on the same axis in one column', () => {
    const W = 633
    const r = createKitRenderer()
    r.draw(fakeCtx(), sized(PAIR, PAIR.frames.length, W, 480))
    const nodes = r.sceneAt(PAIR.frames.length)
    const cells = spanOn(r, nodes.filter((n) => n.key.startsWith('0:cell:')))
    const vars = spanOn(r, nodes.filter((n) => n.key.startsWith('1:')))
    expect(Math.abs(cells[0] - (W - cells[1]))).toBeLessThanOrEqual(1)
    expect(Math.abs(vars[0] - (W - vars[1]))).toBeLessThanOrEqual(1)
    expect(vars[0]).toBeGreaterThan(cells[0])
    // 값이 아직 없는 프레임의 제목과 빈 안내도 같은 축에 놓인다
    r.draw(fakeCtx(), sized(PAIR, 0, W, 480))
    const blank = spanOn(r, r.sceneAt(0).filter((n) => n.key.startsWith('1:')))
    expect(Math.abs(blank[0] - (W - blank[1]))).toBeLessThanOrEqual(1)
  })
})

describe('scene metrics', () => {
  it('counts nodes outside the canvas', () => {
    const nodes = [
      { key: 'a', kind: 'rect', x: 0, y: 0, w: 10, h: 10 },
      { key: 'b', kind: 'rect', x: 95, y: 0, w: 10, h: 10 },
      { key: 'c', kind: 'circle', cx: 50, cy: -5, r: 3 },
      { key: 'd', kind: 'rect', x: 200, y: 0, w: 10, h: 10, opacity: 0 },
    ]
    expect(countOutside(nodes, 100, 100)).toBe(2)
  })

  it('counts overlapping glyph boxes and ignores text in small shapes', () => {
    const t = (key, x, y, text) => ({ key, kind: 'text', x, y, text, size: 12 })
    expect(countTextOverlaps([t('a', 0, 10, 'hello'), t('b', 20, 12, 'world'), t('c', 200, 10, 'far')])).toBe(1)
    expect(glyphBox({ key: 'r', kind: 'rect', x: 0, y: 0, w: 10, h: 10, text: '9' })).toBeNull()
    expect(glyphBox({ key: 'r', kind: 'rect', x: 0, y: 0, w: 40, h: 20, text: '12' })).toMatchObject({ h: 13 })
    expect(sceneMetrics([t('a', 0, 10, 'x')], 100, 100)).toEqual({ outside: 0, overlaps: 0, textText: 0, textShape: 0 })
  })

  it('counts free text that covers circles or lines, but not shapes from the same value', () => {
    // 원점 눈금 글자: 오른쪽 끝이 점의 왼쪽 끝에 닿고, x 축 선이 글자를 가로지른다
    const tick = { key: '0:ynum:0', kind: 'text', x: 106.8, y: 492.7, text: '0', size: 10, align: 'right' }
    const point = { key: '0:point:0', kind: 'circle', cx: 111.8, cy: 492.7, r: 5, src: { name: 'pts', at: 0 } }
    const axis = { key: '0:axis:x', kind: 'line', x1: 46, y1: 492.7, x2: 611, y2: 492.7 }
    expect(countTextShapeOverlaps([tick, point, axis])).toBe(2)
    expect(sceneMetrics([tick, point, axis], 960, 540)).toMatchObject({ overlaps: 2, textText: 0, textShape: 2 })
    const edge = { key: '0:edge:1-2', kind: 'line', x1: 0, y1: 0, x2: 100, y2: 100, src: { name: 'g', at: [0, 1] } }
    const weight = { key: '0:weight:1-2', kind: 'text', x: 50, y: 50, text: '100', size: 11, align: 'center', src: { name: 'g', at: [0, 1] } }
    expect(countTextShapeOverlaps([edge, weight])).toBe(0)
    const far = { key: '0:label:0', kind: 'text', x: 200, y: 200, text: 'a', size: 10 }
    expect(countTextShapeOverlaps([far, point, axis])).toBe(0)
    expect(segmentHitsBox(0, 5, 10, 5, { x: 2, y: 0, w: 4, h: 10 })).toBe(true)
    expect(segmentHitsBox(0, 20, 10, 20, { x: 2, y: 0, w: 4, h: 10 })).toBe(false)
  })
})

describe('unused tail cells of a legacy array or grid', () => {
  const replayOf = (env) => createReplay(env)
  const propsAt = (env, id) => {
    const line = linesOf(env.meta, null, null, env.frames).find((l) => l.title === id)
    const r = replayOf(env)
    return line.props(r.at(r.total), { k: r.total, ops: [] })
  }

  it('finds the used range from values (fill values included), marks, pointers and swaps, and skips null and blank strings', () => {
    const views = [{ id: 'a', type: 'array1d', size: 100, fill: -1 }, { id: 'g', type: 'array2d', rows: 128, cols: 128, fill: 9 }]
    const frames = [
      { op: 'group', args: { ops: [
        { op: 'array1d.set', args: { v: 'a', at: 0, value: 5 } },
        { op: 'array1d.set', args: { v: 'a', at: 40, value: ' ' } },
        { op: 'array1d.set', args: { v: 'a', at: 50, value: null } },
      ] } },
      { op: 'array1d.pointer', args: { v: 'a', name: 'i', at: 6 } },
      { op: 'array1d.pointer', args: { v: 'a', name: 'end', at: 100 } },
      { op: 'array1d.mark', args: { v: 'a', at: 3, tag: 'active' } },
      { op: 'array2d.set', args: { v: 'g', at: [2, 10], value: 1 } },
      { op: 'array2d.mark', args: { v: 'g', at: [6, 1], tag: 'done' } },
      { op: 'array2d.set', args: { v: 'g', at: [90, 90], value: '' } },
    ]
    const e = usedExtents(views, frames)
    // 쓰인 색인 0, 3, 6 과 행 2, 6·열 1, 10 은 빈틈이 있어 sparse 다
    expect(e.get('a')).toEqual({ n: 7, sparse: true })
    expect(e.get('g')).toEqual({ rows: 7, cols: 11, sparse: true })
  })

  it('draws a padded 100-cell array with its 3 used cells and drops the pointer past the cut', () => {
    const env = {
      meta: { views: [{ id: 'p', type: 'array1d', size: 100, chars: true }] },
      frames: [
        { op: 'group', args: { ops: ['R', 'D', 'D', ...Array(97).fill(' ')].map((value, at) => ({ op: 'array1d.set', args: { v: 'p', at, value } })) } },
        { op: 'array1d.pointer', args: { v: 'p', name: 'i', at: 1 } },
        { op: 'array1d.pointer', args: { v: 'p', name: 'end', at: 100 } },
      ],
    }
    const p = propsAt(env, 'p')
    expect(p.values).toEqual(['R', 'D', 'D'])
    expect(p.pointers.map((x) => x.name)).toEqual(['i'])
  })

  it('crops a 128x128 grid to the rows and columns that were written', () => {
    const env = {
      meta: { views: [{ id: 'g', type: 'array2d', rows: 128, cols: 128, fill: 1000000000 }] },
      frames: [
        // 테스트 입력 5x9 를 앞에서부터 채운 격자
        { op: 'group', args: { ops: [...Array(45).keys()].map((k) => ({ op: 'array2d.set', args: { v: 'g', at: [Math.floor(k / 9), k % 9], value: 1 } })) } },
        { op: 'array2d.set', args: { v: 'g', at: [4, 8], value: 7 } },
        { op: 'array2d.mark', args: { v: 'g', at: [4, 8], tag: 'active' } },
      ],
    }
    const p = propsAt(env, 'g')
    expect([p.rows, p.cols, p.values.length]).toEqual([5, 9, 45])
    expect(p.values[4 * 9 + 8]).toBe(7)
    expect(p.tags[4 * 9 + 8]).toBe('active')
  })

  it('keeps small arrays and fully used arrays at their declared size', () => {
    const small = { meta: { views: [{ id: 'a', type: 'array1d', size: TRIM_MIN_SIZE, fill: 0 }] }, frames: [{ op: 'array1d.set', args: { v: 'a', at: 0, value: 1 } }] }
    expect(propsAt(small, 'a').values).toHaveLength(TRIM_MIN_SIZE)
    const full = { meta: { views: [{ id: 'a', type: 'array1d', size: 40, fill: 0 }] }, frames: [{ op: 'array1d.set', args: { v: 'a', at: 39, value: 1 } }] }
    expect(propsAt(full, 'a').values).toHaveLength(40)
    // 프레임을 넘기지 않으면 자르지 않는다
    const line = linesOf(small.meta, null).find((l) => l.title === 'a')
    const r = replayOf(small)
    expect(line.props(r.at(1), { k: 1, ops: [] }).values).toHaveLength(TRIM_MIN_SIZE)
  })
  it('keeps a tail cell whose computed value equals the fill value', () => {
    // 채움값 -1 인 dp 의 마지막 칸에 계산 결과 -1 을 넣은 기록. 답이 그 칸이면 잘려서는 안 된다
    const env = {
      meta: { views: [{ id: 'dp', type: 'array1d', size: 30, fill: -1 }] },
      frames: [
        { op: 'array1d.set', args: { v: 'dp', at: 0, value: 4 } },
        { op: 'array1d.set', args: { v: 'dp', at: 29, value: -1 } },
      ],
    }
    expect(usedExtents(env.meta.views, env.frames).get('dp').n).toBe(30)
    expect(propsAt(env, 'dp').values).toHaveLength(30)
  })

  it('does not cut an array whose used indices skip cells, like a bitmask dp', () => {
    // 4비트 마스크 중 인접 비트가 없는 것만 쓰는 dp(크기 16 은 실제 크기). 쓰인 끝은 10(0b1010)이지만 앞쪽에도 빈 색인이 있다
    const masks = [...Array(16).keys()].filter((m) => !(m & (m >> 1)))
    const env = {
      meta: { views: [{ id: 'dp', type: 'array1d', size: 32, fill: -1 }] },
      frames: masks.map((m) => ({ op: 'array1d.set', args: { v: 'dp', at: m, value: 1 } })),
    }
    expect(usedExtents(env.meta.views, env.frames).get('dp')).toEqual({ n: 11, sparse: true })
    expect(propsAt(env, 'dp').values).toHaveLength(32)
    // 격자도 한 축에 빈틈이 있으면 자르지 않는다
    const grid = {
      meta: { views: [{ id: 'g', type: 'array2d', rows: 20, cols: 20, fill: -1 }] },
      frames: [0, 1, 2].flatMap((r) => [0, 2].map((c) => ({ op: 'array2d.set', args: { v: 'g', at: [r, c], value: 1 } }))),
    }
    expect(usedExtents(grid.meta.views, grid.frames).get('g').sparse).toBe(true)
    const p = propsAt(grid, 'g')
    expect([p.rows, p.cols]).toEqual([20, 20])
  })

  it('does not crop a view whose fill value is 0, since input zeros leave no record', () => {
    // sync 는 채움값과 같은 칸에 set 을 내지 않는다. 아래쪽 행이 전부 0 인 입력 격자와 쓰이지 않은 칸을 구별할 수 없다
    const env = {
      meta: { views: [{ id: 'g', type: 'array2d', rows: 30, cols: 30, fill: 0 }] },
      frames: [{ op: 'array2d.set', args: { v: 'g', at: [2, 3], value: 1 } }],
    }
    expect(usedExtents(env.meta.views, env.frames).has('g')).toBe(false)
    const p = propsAt(env, 'g')
    expect([p.rows, p.cols]).toEqual([30, 30])
  })
})

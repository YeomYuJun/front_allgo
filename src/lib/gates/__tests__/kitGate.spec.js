import { describe, it, expect } from 'vitest'
import { runKitGate, lineStatsOf } from '../kitGate.js'
import { repairDetail } from '../traceGate.js'
import { fakeRun } from './fakeSandbox.js'
import { DEMO } from '../../../services/aiFake.js'

const SOLUTION = [
  "const lines = require('fs').readFileSync(0, 'utf8').trim().split('\\n')",
  "const a = lines[1].split(' ').map(Number)",
  'const pre = new Array(a.length).fill(0)',
  'let sum = 0',
  'for (let i = 0; i < a.length; i++) {',
  '  sum += a[i]',
  '  pre[i] = sum',
  '}',
  'console.log(sum)',
].join('\n')

const examples = [
  { input: '3\n1 2 3\n', output: '6\n' },
  { input: '4\n5 1 2 9\n', output: '17\n' },
]

const REC = { afterLine: 7, call: '__t.rec({ pre, i, sum, a })' }
const SCENE = ["kit.array('pre', { title: 'prefix', marks: [{ tag: 'active', at: 'i' }], pointers: [{ name: 'i', at: 'i' }] })"]
const composition = (over = {}) => ({ insertions: [REC], notes: [], scene: SCENE, notShown: [], claims: [], ...over })
const gate = (over = {}) => runKitGate({ solutionCode: SOLUTION, plan: { focusSample: 1 }, composition: composition(), required: [{ role: 'main', types: ['array1d'] }], examples, run: fakeRun, ...over })

describe('kit gate', () => {
  it('passes a hand-written solution, insertion and scene', async () => {
    const g = await gate()
    expect(g.failed).toBeNull()
    expect(g.ok).toBe(true)
    expect(g.envelopes).toHaveLength(2)
    expect(g.envelopes[0].meta.names.map((n) => n.name).sort()).toEqual(['a', 'i', 'pre', 'sum'])
    expect(g.scene).toEqual(SCENE)
    expect(g.checks.map((c) => c.check)).toEqual(['sceneForm', 'callForm', 'argPurity', 'position', 'outputSame', 'recordSchema', 'sceneBind', 'frameCount', 'determinism', 'sceneRole'])
  })

  it('returns viewStats with the harness shape, one view per scene line', async () => {
    const g = await gate()
    expect(g.viewStats).toHaveLength(2)
    const s = g.viewStats[1]
    expect(s.sample).toBe(1)
    expect(s.frames).toBe(4)
    expect(s.views).toEqual([{ id: 'line0', type: 'array1d', frames: 4, changes: 4, valueChanges: 4 }])
  })

  it('filters claims after passing without changing the verdict', async () => {
    const claims = [
      { expr: 'sum === pre[i]', text: 'prefix cell equals the running sum' },
      { expr: 'sum > 0', text: 'sum is positive' },
      { expr: 'a.x.y', text: 'throws' },
      { expr: 'i >= 0 ? sum === pre[i] : true', text: 'conditional' },
    ]
    const g = await gate({ composition: composition({ claims }), ir: DEMO.ir })
    expect(g.ok).toBe(true)
    expect(g.checks.map((c) => c.check)).toEqual(['sceneForm', 'callForm', 'argPurity', 'position', 'outputSame', 'recordSchema', 'sceneBind', 'frameCount', 'determinism', 'sceneRole'])
    expect(g.claims.kept.map((c) => c.index)).toEqual([0, 3])
    expect(g.claims.dropped.map((c) => [c.index, c.reason])).toEqual([[1, 'false'], [2, 'false']])
    expect(g.claims.inputs).toEqual({ examples: 2, random: 30 })
    expect((await gate()).claims).toBeNull()
  })

  it('fails sceneForm on a bad line', async () => {
    const g = await gate({ composition: composition({ scene: ["kit.array('nope')"] }) })
    expect(g.failed).toBe('sceneForm')
    expect(g.repair.detail[0].code).toBe('SCENE_REF')
    expect(repairDetail(g.repair)).toContain('SCENE_REF')
  })

  it('fails static sceneRole when no line has a required type', async () => {
    const g = await gate({ required: [{ role: 'graph', types: ['graph'] }] })
    expect(g.failed).toBe('sceneRole')
    expect(g.repair.detail.violations[0].code).toBe('ROLE_MISSING')
    expect(g.envelopes).toHaveLength(0)
  })

  it('fails run-time sceneRole when the role line never moves', async () => {
    const g = await gate({ composition: composition({ scene: ["kit.array('a')"] }) })
    expect(g.failed).toBe('sceneRole')
    expect(g.repair.detail.violations[0].code).toBe('ROLE_STATIC')
  })

  it('fails sceneMoves when required is empty and nothing moves', async () => {
    const g = await gate({ required: [], composition: composition({ scene: ["kit.array('a')"] }) })
    expect(g.failed).toBe('sceneMoves')
    const ok = await gate({ required: [] })
    expect(ok.failed).toBeNull()
    expect(ok.checks.at(-1).check).toBe('sceneMoves')
  })

  it('fails callForm on a verb outside kit mode', async () => {
    const g = await gate({ composition: composition({ insertions: [REC, { afterLine: 7, call: "__t.set('x', i, sum)" }] }) })
    expect(g.failed).toBe('callForm')
  })

  it('fails recordSchema on a value rec cannot take', async () => {
    const g = await gate({ composition: composition({ insertions: [REC, { afterLine: 7, call: '__t.rec({ bad: { x: [1] } })' }] }) })
    expect(g.failed).toBe('recordSchema')
    expect(g.repair.detail.violations[0].code).toBe('REC_VALUE')
  })

  it('fails sceneBind when the last frame does not fit the component', async () => {
    const g = await gate({ required: [], composition: composition({ scene: ["kit.grid('pre')"] }) })
    expect(g.failed).toBe('sceneBind')
    expect(g.repair.detail.violations[0]).toMatchObject({ code: 'BIND_KIND', line: 0, path: 'pre' })
  })

  it('fails outputSame when the instrumented run prints something else', async () => {
    const run = async (lang, req) => {
      const r = await fakeRun(lang, req)
      return req.prelude ? { ...r, stdout: `${r.stdout}x` } : r
    }
    expect((await gate({ run })).failed).toBe('outputSame')
  })

  it('fails determinism when a repeated run records other frames', async () => {
    let n = 0
    const run = async (lang, req) => {
      const r = await fakeRun(lang, req)
      if (req.prelude && ++n % 2 === 0) r.extra.frames = r.extra.frames.slice(1)
      return r
    }
    expect((await gate({ run })).failed).toBe('determinism')
  })

  it('excludes examples over the record or frame limits and fails frameCount when none is left', async () => {
    const big = { input: `5000\n${Array.from({ length: 5000 }, () => 1).join(' ')}\n`, output: '5000\n' }
    const g = await gate({ examples: [big, ...examples], plan: {} })
    expect(g.failed).toBeNull()
    expect(g.excluded).toEqual([0])
    expect(g.warnings[0]).toMatchObject({ kind: 'frame-limit', code: 'REC_TOO_LARGE' })
    const none = await gate({ maxFrames: 1 })
    expect(none.failed).toBe('frameCount')
    expect(none.excluded).toEqual([0, 1])
  })

  it('counts changes per line from rec frames', () => {
    const env = {
      meta: { schema: 'agm-trace/1', views: [], names: [{ name: 'x', kind: 'scalar' }, { name: 'y', kind: 'scalar' }], sample: 3 },
      frames: [{ op: 'rec', args: { set: { x: 1, y: 1 } } }, { op: 'rec', args: { set: { x: 2 } } }],
    }
    const lines = [{ line: 0, names: ['x'], views: [], comp: { legacyType: 'scalars', name: 'vars' } }, { line: 1, names: ['y'], views: [], comp: { legacyType: null, name: 'plane' } }]
    expect(lineStatsOf(env, lines)).toEqual({
      sample: 3, frames: 2,
      views: [{ id: 'line0', type: 'scalars', frames: 2, changes: 2, valueChanges: 2 }, { id: 'line1', type: 'plane', frames: 1, changes: 1, valueChanges: 1 }],
    })
  })
})

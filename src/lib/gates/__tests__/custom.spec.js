import { describe, it, expect, afterEach } from 'vitest'
import { resolveCustom, customEnabled, setCustomSetting } from '../../customSetting.js'
import {
  customLookup, customSyntax, cleanNodes, buildCustomScenes,
  attachCustomScenes, customComponent, customProps, refBoxes, CUSTOM_FRAMES, CUSTOM_NODES, REF_W,
} from '@allgomath/scenekit/scene/custom.js'
import { checkComposition } from '@allgomath/scenekit/scene/compose.js'
import { createKitRenderer } from '@allgomath/scenekit/render/kitRenderer.js'
import { makeEnv, getComponent } from '@allgomath/scenekit/scene/registry.js'
import { checkScene } from '@allgomath/scenekit/scene/node.js'
import { runKitGate } from '../kitGate.js'
import { fakeRun } from './fakeSandbox.js'
import { validateTrace } from '@allgomath/scenekit/trace/schema.js'
import { createGenericRenderer } from '@allgomath/scenekit/render/legacy/genericRenderer.js'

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
// 칸마다 사각형 하나와 글자 하나. key 는 칸 번호라 프레임 사이에 같다
const BARS = [
  'const v = value.value, n = v.length, cw = box.w / n, out = []',
  'for (let i = 0; i < n; i++) {',
  "  out.push({ key: 'c' + i, kind: 'rect', x: box.x + i * cw, y: box.y, w: cw - 2, h: 20, fill: v[i] ? 'st:active' : 'cell', extra: 1, src: { at: i } })",
  "  out.push({ key: 't' + i, kind: 'text', x: box.x + i * cw, y: box.y + 10, text: String(v[i]) })",
  '}',
  'return out',
].join('\n')
const SCENE = ["kit.array('pre', { title: 'prefix' })", "kit.custom('pre', { use: 'bars', title: 'bars' })"]
const composition = (over = {}) => ({ insertions: [REC], notes: [], scene: SCENE, notShown: [], claims: [], custom: [{ name: 'bars', code: BARS, why: 'test' }], ...over })
const gate = (over = {}) => runKitGate({ solutionCode: SOLUTION, plan: { focusSample: 1 }, composition: composition(), required: [], examples, run: fakeRun, custom: true, ...over })

afterEach(() => setCustomSetting(null))

describe('custom setting', () => {
  it('reads explicit, dev query and env values in that order', () => {
    expect(resolveCustom({})).toBe('off')
    expect(resolveCustom({ envValue: 'on' })).toBe('on')
    expect(resolveCustom({ search: '?custom=on', dev: true, envValue: 'off' })).toBe('on')
    expect(resolveCustom({ search: '?custom=on', dev: false })).toBe('off')
    expect(resolveCustom({ explicit: 'off', search: '?custom=on', dev: true })).toBe('off')
    expect(customEnabled()).toBe(false)
    setCustomSetting('on')
    expect(customEnabled()).toBe(true)
  })

  it('hides kit.custom from the checker when off', () => {
    expect(customLookup(false)('custom')).toBeNull()
    expect(customLookup(true)('custom')).toBe(customComponent)
    expect(customLookup(false)('array')).toBe(getComponent('array'))
    expect(getComponent('custom')).toBeNull()
  })
})

describe('custom code and nodes', () => {
  it('parses a function body without running it', () => {
    expect(customSyntax(BARS)).toBeNull()
    expect(customSyntax('return [')).toMatch(/does not parse/)
    expect(customSyntax('}); (function () {')).toMatch(/one function body|does not parse/)
    expect(customSyntax('await x')).toMatch(/does not parse|synchronous/)
    expect(customSyntax('')).toMatch(/non-empty/)
  })

  it('keeps known fields, stringifies number keys and moves src.at to at', () => {
    const r = cleanNodes([{ key: 1, kind: 'rect', x: 0, y: 0, w: 1, h: 1, fill: 'cell', onclick: 'x', src: { at: 2, name: 'evil' } }])
    expect(r.nodes).toEqual([{ key: '1', kind: 'rect', x: 0, y: 0, w: 1, h: 1, fill: 'cell', at: 2 }])
  })

  it('rejects hex colors, missing shape fields, duplicate keys, too many nodes and thrown errors', () => {
    expect(cleanNodes([{ key: 'a', kind: 'rect', x: 0, y: 0, w: 1, h: 1, fill: '#fff' }]).error).toMatch(/NODE_COLOR/)
    expect(cleanNodes([{ key: 'a', kind: 'circle', cx: 0, cy: 0 }]).error).toMatch(/NODE_FIELD/)
    expect(cleanNodes([{ key: 'a', kind: 'line', x1: 0, y1: 0, x2: 1, y2: 1 }, { key: 'a', kind: 'line', x1: 0, y1: 0, x2: 1, y2: 1 }]).error).toMatch(/NODE_DUP/)
    const many = Array.from({ length: CUSTOM_NODES + 1 }, (_, i) => ({ key: `k${i}`, kind: 'line', x1: 0, y1: 0, x2: 1, y2: 1 }))
    expect(cleanNodes(many).error).toMatch(/at most/)
    expect(cleanNodes({ error: 'boom' }).error).toMatch(/boom/)
    expect(cleanNodes('x').error).toMatch(/array/)
  })

  it('moves prebuilt nodes from the reference box into the drawn box and keys them by line', () => {
    const props = { nodes: [{ key: 'c0', kind: 'circle', cx: 100, cy: 50, r: 10, at: 3 }], ref: { x: 0, y: 0, w: 200, h: 100 }, path: 'pre', title: 'bars', use: 'bars' }
    const nodes = customComponent.build(props, { x: 10, y: 0, w: 400, h: 122 }, makeEnv(2))
    const c = nodes.find((n) => n.kind === 'circle')
    expect(c).toMatchObject({ key: '2:custom:c0', cx: 210, cy: 22 + 50, r: 10, src: { name: 'pre', at: 3 } })
    expect(c.at).toBeUndefined()
    expect(nodes[0]).toMatchObject({ key: '2:title:0', text: 'bars' })
    expect(checkScene(nodes)).toEqual([])
  })

  it('gives each line its area under the title on the 800x480 reference canvas', () => {
    const lines = SCENE.map((t, line) => ({ line, opts: {}, comp: line ? customComponent : getComponent('array') }))
    const boxes = refBoxes(lines)
    expect(boxes[1].x).toBe(0)
    expect(boxes[1].w).toBe(REF_W - 24)
    expect(boxes[0].h).toBeGreaterThan(0)
  })
})

describe('kit gate with custom lines', () => {
  it('fails the scene check when custom is off or use names no entry', async () => {
    const off = await gate({ custom: false })
    expect(off.failed).toBe('sceneForm')
    expect(off.repair.detail[0]).toMatchObject({ code: 'SCENE_CALL', line: 1 })
    const form = checkComposition(["kit.custom('pre', { use: 'nope' })", "kit.custom('pre')"], { recNames: new Set(['pre']), lookup: customLookup(true), customNames: new Set(['bars']) })
    expect(form.violations.map((v) => v.code)).toEqual(['SCENE_REF', 'SCENE_OPTION'])
  })

  it('prebuilds nodes for every kept envelope and keeps the envelope valid for the old checks and renderer', async () => {
    const g = await gate()
    expect(g.ok).toBe(true)
    expect(g.checks.map((c) => c.check)).toEqual(['sceneForm', 'callForm', 'argPurity', 'position', 'outputSame', 'recordSchema', 'sceneBind', 'frameCount', 'determinism', 'customBuild', 'sceneMoves'])
    expect(g.viewStats[0].views[1].type).toBe('custom')
    for (const env of g.envelopes) {
      const s = env.meta.custom[1]
      expect(s).toMatchObject({ path: 'pre', use: 'bars', built: env.frames.length, total: env.frames.length })
      expect(s.frames).toHaveLength(env.frames.length + 1)
      expect(s.frames[0]).toBeNull()
      expect(s.frames[1].filter((n) => n.kind === 'rect')).toHaveLength(env.meta.sample === 0 ? 3 : 4)
      expect(s.frames[1][0]).not.toHaveProperty('extra')
      expect(validateTrace(env)).toEqual([])
      const legacy = createGenericRenderer()
      expect(() => legacy.stat({ meta: env.meta, frames: env.frames, head: 1, phase: 'done', W: 600, H: 400, input: null })).not.toThrow()
    }
  })

  it('reports CUSTOM_BUILD with line, example and frame when the code throws on a value', async () => {
    const code = "if (value.value[2] > 0) throw new Error('bad cell'); return []"
    const g = await gate({ composition: composition({ custom: [{ name: 'bars', code, why: '' }] }) })
    expect(g.failed).toBe('customBuild')
    const v = g.repair.detail.violations[0]
    expect(v).toMatchObject({ code: 'CUSTOM_BUILD', line: 1, example: 0 })
    expect(v.frame).toBe(3)
    expect(v.message).toMatch(/bad cell/)
  })

  it('reports CUSTOM_BUILD for a syntax error and for a non-array result', async () => {
    const syntax = await gate({ composition: composition({ custom: [{ name: 'bars', code: 'return [', why: '' }] }) })
    expect(syntax.failed).toBe('customBuild')
    expect(syntax.repair.detail.violations[0].message).toMatch(/does not parse/)
    const notArray = await gate({ composition: composition({ custom: [{ name: 'bars', code: 'return 1', why: '' }] }) })
    expect(notArray.repair.detail.violations[0].message).toMatch(/array/)
  })

  it('draws the prebuilt nodes with the kit renderer and the placeholder where no node was built', async () => {
    const g = await gate()
    const env = g.envelopes[1]
    const r = createKitRenderer()
    const view = { meta: env.meta, frames: env.frames, head: 2, phase: 'done', W: 800, H: 480, input: { record: 'kit', composition: composition({ scene: g.scene }) } }
    r.stat(view)
    const at2 = r.sceneAt(2)
    const rects = at2.filter((n) => n.key.startsWith('1:custom:c'))
    expect(rects).toHaveLength(4)
    expect(rects[0].src).toEqual({ name: 'pre', at: 0 })
    expect(r.sceneAt(0).some((n) => n.key.startsWith('1:custom:'))).toBe(false)
    expect(r.sceneAt(0).some((n) => n.key === '1:empty:0')).toBe(true)
  })

  it('builds only the first frames up to the cap and records how many', async () => {
    const frames = Array.from({ length: CUSTOM_FRAMES + 5 }, (_, k) => ({ op: 'rec', args: { set: { x: k } }, line: 1 }))
    const env = { meta: { schema: 'agm-trace/1', views: [], names: [{ name: 'x', kind: 'scalar' }], sample: 0 }, frames }
    const lines = [{ line: 0, name: 'custom', arg: 'x', opts: { use: 'n' }, comp: customComponent }]
    const b = await buildCustomScenes({ env, lines, custom: [{ name: 'n', code: "return [{ key: 'v', kind: 'text', x: 0, y: 0, text: String(value.value) }]" }], run: fakeRun })
    expect(b.violations).toEqual([])
    const s = b.scenes[0]
    expect(s.built).toBe(CUSTOM_FRAMES)
    expect(s.total).toBe(CUSTOM_FRAMES + 5)
    expect(s.frames).toHaveLength(CUSTOM_FRAMES + 1)
    expect(s.frames[CUSTOM_FRAMES][0].text).toBe(String(CUSTOM_FRAMES - 1))
    expect(customProps(env.meta && { custom: b.scenes }, 0, CUSTOM_FRAMES + 2, 't').error.code).toBe('CUSTOM_NONE')
  })

  it('attaches nodes to a new envelope from a passed composition', async () => {
    const g = await gate()
    const env = JSON.parse(JSON.stringify(g.envelopes[0]))
    delete env.meta.custom
    const vs = await attachCustomScenes({ env, composition: composition({ scene: g.scene }), run: fakeRun })
    expect(vs).toEqual([])
    expect(env.meta.custom[1].frames[1].length).toBeGreaterThan(0)
    const none = { meta: {}, frames: [] }
    expect(await attachCustomScenes({ env: none, composition: composition({ custom: [] }), run: fakeRun })).toEqual([])
    expect(none.meta.custom).toBeUndefined()
  })
})

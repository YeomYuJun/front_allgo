import { describe, it, expect } from 'vitest'
import { runKitGate } from '../kitGate.js'
import { fakeRun } from './fakeSandbox.js'
import { createKitRenderer } from '@allgomath/scenekit/render/kitRenderer.js'

/* 게이트를 통과한 봉투를 키트 렌더러로 프레임마다 장면으로 만든다. 반환: 프레임별 노드 배열 */
function scenes(g, composition) {
  const env = g.envelopes[0]
  const r = createKitRenderer()
  const view = { frames: env.frames, meta: env.meta, input: { record: 'kit', composition }, W: 800, H: 480, head: 0 }
  r.stat(view)
  return env.frames.map((_, i) => r.sceneAt(i + 1))
}

describe('kit gate with linked objects, a three-level table and a value history', () => {
  it('draws a linked list built from the input as a graph', async () => {
    const code = [
      "const a = require('fs').readFileSync(0, 'utf8').trim().split(/\\s+/).map(Number)",
      'let head = null',
      'for (let i = a.length - 1; i >= 0; i--) {',
      '  head = { val: a[i], next: head }',
      '}',
      'let cur = head',
      'let sum = 0',
      'while (cur !== null) {',
      '  sum += cur.val',
      '  cur = cur.next',
      '}',
      'console.log(sum)',
    ].join('\n')
    const composition = {
      insertions: [{ afterLine: 4, call: '__t.rec({ head })' }, { afterLine: 9, call: '__t.rec({ head, cur, sum })' }],
      notes: [], notShown: [], claims: [],
      scene: ["kit.graph('head', { title: 'list', marks: [{ tag: 'active', at: 'cur' }] })", "kit.vars(['sum'])"],
    }
    const g = await runKitGate({ solutionCode: code, plan: { focusSample: 0 }, composition, required: [], examples: [{ input: '4 7 1\n', output: '12\n' }], run: fakeRun })
    expect(g.failed).toBeNull()
    expect(g.envelopes[0].meta.names.find((n) => n.name === 'head').kind).toBe('refs')
    const all = scenes(g, composition)
    const last = all[all.length - 1]
    expect(last.filter((n) => n.kind === 'circle').map((n) => n.text)).toEqual(['4', '7', '1'])
    expect(last.filter((n) => n.kind === 'circle' && n.tag === 'active')).toHaveLength(1)
  })

  it('draws the layer being filled of a three-level table', async () => {
    const code = [
      "const n = Number(require('fs').readFileSync(0, 'utf8').trim())",
      'const dp = Array.from({ length: n + 1 }, () => Array.from({ length: 2 }, () => [0, 0]))',
      'dp[0][0][0] = 1',
      'for (let i = 1; i <= n; i++) {',
      '  for (let j = 0; j < 2; j++) {',
      '    dp[i][j][0] = dp[i - 1][j][0] + dp[i - 1][1 - j][1]',
      '    dp[i][j][1] = dp[i - 1][j][0]',
      '  }',
      '}',
      'console.log(dp[n][0][0] + dp[n][1][0])',
    ].join('\n')
    const composition = {
      insertions: [{ afterLine: 3, call: '__t.rec({ dp })' }, { afterLine: 8, call: '__t.rec({ dp, i })' }],
      notes: [], notShown: [], claims: [],
      scene: ["kit.grid('dp', { title: 'dp', layer: 'i' })", "kit.vars(['i'])"],
    }
    const g = await runKitGate({ solutionCode: code, plan: { focusSample: 0 }, composition, required: [{ role: 'table', types: ['array2d'] }], examples: [{ input: '3\n', output: '2\n' }], run: fakeRun })
    expect(g.failed).toBeNull()
    expect(g.envelopes[0].meta.names.find((n) => n.name === 'dp').kind).toBe('cube')
    const all = scenes(g, composition)
    expect(all[all.length - 1].find((n) => n.kind === 'text' && n.text === 'dp [3]')).toBeTruthy()
  })

  it('draws how the bounds of a binary search move', async () => {
    const code = [
      "const t = Number(require('fs').readFileSync(0, 'utf8').trim())",
      'let lo = 0',
      'let hi = 1000',
      'while (lo < hi) {',
      '  const mid = (lo + hi - ((lo + hi) % 2)) / 2',
      '  if (mid * mid >= t) {',
      '    hi = mid',
      '  } else {',
      '    lo = mid + 1',
      '  }',
      '}',
      'console.log(lo)',
    ].join('\n')
    const composition = {
      insertions: [{ afterLine: 3, call: '__t.rec({ lo, hi })' }, { afterLine: 10, call: '__t.rec({ lo, hi, mid })' }],
      notes: [], notShown: [], claims: [],
      scene: ["kit.series(['lo', 'hi'], { title: 'bounds' })", "kit.vars(['lo', 'hi', 'mid'])"],
    }
    const g = await runKitGate({ solutionCode: code, plan: { focusSample: 0 }, composition, required: [], examples: [{ input: '50\n', output: '8\n' }], run: fakeRun })
    expect(g.failed).toBeNull()
    const all = scenes(g, composition)
    const paths = all[all.length - 1].filter((n) => n.kind === 'path')
    expect(paths).toHaveLength(2)
    expect(paths.some((p) => p.points.length > 4)).toBe(true)
  })
})

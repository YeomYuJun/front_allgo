import { describe, it, expect } from 'vitest'
import { analyse, answerShown } from '../../../scripts/ai-record.mjs'
import { qualityFails, FAILING, COUNTED } from '../../../scripts/ai-quality.mjs'

// 직접 쓴 풀이와 기록. 배열의 최댓값을 찾아 두 배를 출력한다
const CODE = ['const a = [3, 1, 2];', 'let best = 0;', 'for (let i = 0; i < 3; i++) {', '  best = Math.max(best, a[i]);', '}', 'console.log(best * 2);'].join('\n')
const VIEWS = [{ id: 'a', type: 'array1d', size: 3 }, { id: 'vars', type: 'scalars' }]
const set = (at, value) => ({ op: 'array1d.set', args: { v: 'a', at, value } })
const mark = (at) => ({ op: 'array1d.mark', args: { v: 'a', at, tag: 'active' } })
const unmark = (at) => ({ op: 'array1d.unmark', args: { v: 'a', at } })
const ptr = (at) => ({ op: 'array1d.pointer', args: { v: 'a', name: 'i', at } })
const scalar = (name, value) => ({ op: 'scalars.set', args: { v: 'vars', name, value } })
const group = (line, ops) => ({ op: 'group', args: { ops }, line })

function record(frames, insertions) {
  const env = { meta: { schema: 'agm-trace/1', views: VIEWS, sample: 0 }, frames }
  const rec = { record: 'verbs', solution: { code: CODE }, insertions, notes: [], plan: { views: [] }, problem: { samples: [{ input: '', output: '6\n' }] } }
  return { rec, env }
}

const kinds = (r) => [...new Set(r.findings.map((f) => f.kind))]

describe('replay lint on a saved record', () => {
  it('flags a missing answer, piled active marks and a pointer left behind its variable', () => {
    const frames = [
      group(1, [set(0, 3), set(1, 1), set(2, 2)]),
      group(4, [mark(0), ptr(0), scalar('i', 0), scalar('best', 3)]),
      group(4, [mark(1), scalar('i', 1), scalar('best', 3)]),
      group(4, [mark(2), scalar('i', 2), scalar('best', 3)]),
    ]
    const { rec, env } = record(frames, [{ afterLine: 1, call: "__t.sync('a', a)" }, { afterLine: 4, call: "__t.mark('a', i, 'active')" }])
    const r = analyse(rec, env, 0)
    expect(kinds(r)).toEqual(expect.arrayContaining(['answer', 'active', 'stale']))
    expect(r.answer.ok).toBe(false)
  })

  it('passes when the answer is shown, one cell is active and the pointer follows', () => {
    const frames = [
      group(1, [set(0, 3), set(1, 1), set(2, 2)]),
      group(4, [mark(0), ptr(0), scalar('i', 0), scalar('best', 3)]),
      group(4, [unmark(0), mark(1), ptr(1), scalar('i', 1), scalar('best', 3)]),
      group(4, [unmark(1), mark(2), ptr(2), scalar('i', 2), scalar('best', 3)]),
      group(6, [scalar('answer', 6)]),
    ]
    const { rec, env } = record(frames, [{ afterLine: 1, call: "__t.sync('a', a)" }, { afterLine: 4, call: "__t.mark('a', i, 'active')" }, { afterLine: 6, call: "__t.set('vars', 'answer', best * 2)" }])
    const r = analyse(rec, env, 0)
    for (const k of ['answer', 'active', 'stale', 'dead', 'cramped']) expect(kinds(r)).not.toContain(k)
    expect(r.answer.ok).toBe(true)
  })

  it('reports a record placed after break as dead', () => {
    const code = ['let n = 0;', 'for (const x of [1, 2, 3]) {', '  n += x;', '  if (n > 2) {', '    break;', '  }', '}'].join('\n')
    const env = { meta: { schema: 'agm-trace/1', views: [{ id: 'vars', type: 'scalars' }], sample: 0 }, frames: [{ op: 'scalars.set', args: { v: 'vars', name: 'n', value: 1 }, line: 3 }] }
    const rec = { record: 'verbs', solution: { code }, insertions: [{ afterLine: 3, call: "__t.set('vars', 'n', n)" }, { afterLine: 5, call: "__t.set('vars', 'stop', n)" }], notes: [] }
    const dead = analyse(rec, env, 0).findings.filter((f) => f.kind === 'dead')
    expect(dead).toHaveLength(1)
    expect(dead[0].msg).toContain('5번 줄')
  })
})

describe('answerShown', () => {
  const node = (key, text) => ({ key, kind: 'text', text, src: { name: 'x', at: null } })
  it('looks for the last expected token in value texts and skips loop counters', () => {
    expect(answerShown('4', [node('1:value:j', '4')], new Set(['j'])).ok).toBe(false)
    expect(answerShown('4', [node('1:value:best', '4')], new Set(['j'])).ok).toBe(true)
    expect(answerShown('300\n864', [node('1:value:ans', '864')]).ok).toBe(true)
    expect(answerShown('YES', [node('1:value:ok', 'true')]).ok).toBe(false)
    expect(answerShown('0.5', [node('1:value:p', '0.50001')]).ok).toBe(true)
  })

  it('joins character cells for words and does not judge grid output', () => {
    const cells = ['A', 'B', 'B', 'A'].map((ch, i) => node(`0:cell:${i}`, ch))
    expect(answerShown('ABBA', cells).ok).toBe(true)
    expect(answerShown('....\nO...', cells)).toBe(null)
  })
})

describe('qualityFails', () => {
  it('fails on failing kinds only and on invisible steps above the ratio', () => {
    expect(FAILING.some((k) => COUNTED.includes(k))).toBe(false)
    const f = (kind, msg = '') => ({ kind, msg })
    expect(qualityFails([f('skip'), f('pointer'), f('lag'), f('line')], 10)).toEqual([])
    // 정답 표시(answer)는 재생 품질 실패가 아니라 정답 표시율로 따로 센다
    expect(qualityFails([f('answer'), f('stale'), f('answer')], 10)).toEqual(['stale'])
    expect(qualityFails([f('invisible', '20단계 중 2단계는 장면이 직전 단계와 같다')], 20)).toEqual([])
    expect(qualityFails([f('invisible', '20단계 중 3단계는 장면이 직전 단계와 같다')], 20)).toEqual(['invisible'])
  })
})

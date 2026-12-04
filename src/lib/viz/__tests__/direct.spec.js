import { describe, it, expect } from 'vitest'
import { directSetting, chapters, lineRefs, refsOf, focusSet, applyFocus, DIM } from '../direct.js'

const replayOf = (lines) => ({ total: lines.length, line: (k) => lines[k - 1] ?? null })

describe('directSetting', () => {
  it('takes ?direct= when allowed, then the env value, then off', () => {
    expect(directSetting('off', '?direct=on', true)).toBe('on')
    expect(directSetting('on', '?direct=on', false)).toBe('on')
    expect(directSetting('off', '?direct=on', false)).toBe('off')
    expect(directSetting('maybe', '?direct=x', true)).toBe('off')
    expect(directSetting(undefined)).toBe('off')
  })
})

describe('chapters', () => {
  it('starts a chapter at the first frame whose line is the note line and merges notes on the same frame', () => {
    const r = replayOf([3, 5, 5, 8, 3, 8])
    const notes = [
      { afterLine: 8, text: 'relax' },
      { afterLine: 3, text: 'start' },
      { afterLine: 5, text: 'scan' },
      { afterLine: 9, text: 'never' },
    ]
    expect(chapters(r, notes)).toEqual([
      { k: 1, text: 'start', lines: [3] },
      { k: 2, text: 'scan', lines: [5] },
      { k: 4, text: 'relax', lines: [8] },
    ])
  })

  it('returns nothing when fewer than two chapters remain', () => {
    expect(chapters(replayOf([3, 3]), [{ afterLine: 3, text: 'a' }, { afterLine: 3, text: 'b' }])).toEqual([])
    expect(chapters(replayOf([1]), [])).toEqual([])
    expect(chapters(replayOf([1, 2]), [{ afterLine: 1, text: ' ' }, { afterLine: 2, text: 'x' }])).toEqual([])
  })
})

describe('focus', () => {
  const scene = [
    "kit.grid('board', { marks: [{ tag: 'active', at: 'cur' }] })",
    "kit.queue('q')",
    'not a line',
    "kit.vars(['steps', 'best'])",
    "kit.tree('@calls')",
  ]

  it('reads the names and tree views each line refers to, skipping lines the renderer skips', () => {
    const refs = lineRefs(scene)
    expect(refs.map((r) => [...r.names])).toEqual([['board', 'cur'], ['q'], ['steps', 'best'], []])
    expect([...refs[3].views]).toEqual(['calls'])
    const comp = { scene }
    expect(refsOf(comp)).toBe(refsOf(comp))
  })

  it('focuses the lines that read a changed name, and nothing when none or all of them do', () => {
    const refs = lineRefs(scene)
    const t = (names, views = []) => ({ names: new Set(names), views: new Set(views) })
    expect([...focusSet(refs, t(['cur']))]).toEqual([0])
    expect([...focusSet(refs, t(['q', 'best']))]).toEqual([1, 2])
    expect([...focusSet(refs, t([], ['calls']))]).toEqual([3])
    expect(focusSet(refs, t([]))).toBeNull()
    expect(focusSet(refs, t(['other']))).toBeNull()
    expect(focusSet(refs, t(['board', 'q', 'steps'], ['calls']))).toBeNull()
  })

  it('dims nodes outside the focus by the key line prefix', () => {
    const nodes = [{ key: '0:cell:1' }, { key: '1:item:0', opacity: 0.5 }, { key: 'legend' }, {}]
    const out = applyFocus(nodes, new Set([0]))
    expect(out[0]).toBe(nodes[0])
    expect(out[1].opacity).toBeCloseTo(0.5 * DIM)
    expect(out[2]).toBe(nodes[2])
    expect(out[3]).toBe(nodes[3])
    expect(applyFocus(nodes, null)).toBe(nodes)
  })
})

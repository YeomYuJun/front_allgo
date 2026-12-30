import { describe, it, expect } from 'vitest'
import { createTracer } from '../runtime.js'
import { createReplay } from '../replay.js'
import { normalizeWhy } from '../schema.js'
import { recNamesOf } from '../../scene/compose.js'
import { applyWhy } from '../../scene/emphasis.js'

describe('step reasons (__why, __from)', () => {
  it('attaches the reason to the frame and keeps it out of the recorded names', () => {
    const { __t, envelope } = createTracer()
    const dp = [1, 1, 0, 0]
    __t.__l(1)
    __t.rec({ dp })
    for (let i = 2; i < 4; i++) {
      dp[i] = dp[i - 1] + dp[i - 2]
      __t.__l(3)
      __t.rec({ dp, i, __why: 'dp[' + i + '] = ' + dp[i - 1] + ' + ' + dp[i - 2] + ' = ' + dp[i], __from: { dp: [i - 1, [i - 2]] } })
    }
    // 값이 바뀌지 않아 프레임이 나가지 않는 기록의 근거는 버려진다
    __t.rec({ dp, __why: 'nothing changed' })
    const env = envelope()
    expect(env.frames).toHaveLength(3)
    expect(env.frames[0].why).toBeUndefined()
    expect(env.frames[1].why).toEqual({ text: 'dp[2] = 1 + 1 = 2', from: { dp: [[1], [0]] } })
    expect(env.frames[2].why.text).toBe('dp[3] = 2 + 1 = 3')
    expect(env.meta.names.map((n) => n.name).sort()).toEqual(['dp', 'i'])
    expect([...createReplay(env).at(2).touched.names].sort()).toEqual(['dp', 'i'])
  })

  it('drops malformed parts and reads the reason of a grouped frame', () => {
    expect(normalizeWhy('', { a: [1] })).toBeNull()
    expect(normalizeWhy('x'.repeat(300), null).text).toHaveLength(200)
    expect(normalizeWhy('t', { a: [1, -1, 'k', [0, 1, 2, 3]], 'bad name': [1], b: 3 })).toEqual({ text: 't', from: { a: [[1]] } })
    const { __t, envelope } = createTracer()
    __t.__l(2)
    __t.begin(); __t.rec({ a: [1], __why: 'grouped', __from: { b: [[0, 1]] } }); __t.end()
    const env = envelope()
    expect(env.frames[0].why).toEqual({ text: 'grouped', from: { b: [[0, 1]] } })
    expect([...createReplay(env).at(1).touched.names].sort()).toEqual(['a', 'b'])
  })

  it('leaves the reserved keys out of the names a scene line may read', () => {
    expect([...recNamesOf([{ afterLine: 1, call: "__t.rec({ dp, __why: 'x' + i, __from: { dp: [[i]] } })" }])]).toEqual(['dp'])
  })
})

describe('applyWhy', () => {
  const cell = (line, name, at, x, recent) => ({ key: `${line}:cell:${at}`, kind: 'rect', x, y: 0, w: 20, h: 20, text: '1', src: { name, at }, ...(recent ? { recent: true } : {}) })

  it('outlines the cells a step read and draws arrows to the changed cell', () => {
    const scene = [cell(0, 'dp', 0, 0), cell(0, 'dp', 1, 24), cell(0, 'dp', 2, 48, true)]
    const out = applyWhy(scene, { dp: [[0], [1]] })
    expect(out.filter((n) => n.key.includes(':whyring:')).map((n) => n.key)).toEqual(['0:whyring:0', '0:whyring:1'])
    const arrows = out.filter((n) => n.kind === 'arrow')
    expect(arrows).toHaveLength(2)
    expect(arrows.every((a) => !a.span && a.x2 > a.x1)).toBe(true)
  })

  it('boxes a long run of cells with one arrow and marks an arrow to another line', () => {
    const scene = [0, 1, 2, 3, 4].map((i) => cell(0, 'down', i, i * 24)).concat([{ ...cell(1, 'dp', 2, 48, true), y: 80 }])
    const out = applyWhy(scene, { down: [0, 1, 2, 3, 4] })
    expect(out.filter((n) => n.key === '0:whybox:0')).toHaveLength(1)
    const arrows = out.filter((n) => n.kind === 'arrow')
    expect(arrows).toHaveLength(1)
    expect(arrows[0].span).toBe(true)
    expect(applyWhy(scene, { nope: [0] })).toBe(scene)
  })
})

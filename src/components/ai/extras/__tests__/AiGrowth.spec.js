import { describe, it, expect, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { DEMO } from '../../../../services/aiFake.js'
import { fakeRun } from '../../../../lib/gates/__tests__/fakeSandbox.js'

// after 번 실행한 뒤의 실행은 오류로 끝난다
const fail = vi.hoisted(() => ({ after: Infinity }))
vi.mock('../../../../lib/sandbox/host.js', () => ({
  createSandboxRunner: () => {
    let n = 0
    return { run: async (lang, req) => (n++ < fail.after ? fakeRun(lang, req) : { status: 'error', stdout: '', extra: null }), dispose() {} }
  },
}))
vi.mock('../../../../lib/gates/growth.js', async (orig) => {
  const m = await orig()
  return { ...m, measureGrowth: (args) => m.measureGrowth({ ...args, scales: [0.0001, 0.001, 0.01] }) }
})

const { default: AiGrowth } = await import('../AiGrowth.vue')

describe('AiGrowth', () => {
  it('stays hidden until the run is done', () => {
    const w = mount(AiGrowth, { props: { S: { phase: 'running', solution: null, ir: null } } })
    expect(w.find('section').exists()).toBe(false)
  })

  it('measures the verified solution and draws one point per input size with the fitted exponent', async () => {
    const S = { phase: 'done', solution: DEMO.solution, ir: DEMO.ir, hash: 'h' }
    const w = mount(AiGrowth, { props: { S, lab: null, renderer: null } })
    await w.find('button').trigger('click')
    await flushPromises()
    expect(w.findAll('circle')).toHaveLength(3)
    expect(w.find('.sum').text()).toContain('N 값이 10배가 되면')
    expect(w.text()).toContain('N^1.0')
  })

  it('keeps the chart and says where it stopped when a larger input fails', async () => {
    fail.after = 4
    const S = { phase: 'done', solution: DEMO.solution, ir: DEMO.ir, hash: 'h' }
    const w = mount(AiGrowth, { props: { S, lab: null, renderer: null } })
    await w.find('button').trigger('click')
    await flushPromises()
    expect(w.findAll('circle')).toHaveLength(2)
    expect(w.text()).toContain('끝까지 실행되지 않아 여기까지')
  })
})

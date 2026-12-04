import { describe, it, expect, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { DEMO } from '../../../../services/aiFake.js'
import { fakeRun } from '../../../../lib/gates/__tests__/fakeSandbox.js'

vi.mock('../../../../lib/sandbox/host.js', () => ({ createSandboxRunner: () => ({ run: fakeRun, dispose() {} }) }))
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
    expect(w.find('.sum').text()).toContain('N^1.0')
  })
})

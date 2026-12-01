import { mount } from '@vue/test-utils'
import { describe, it, expect } from 'vitest'
import Stepper from '../Stepper.vue'

describe('Stepper', () => {
  it('applies state classes, marks the current step and omits the last bar', () => {
    const steps = [
      { label: '접수', state: 'done' },
      { label: '문제 분석', state: 'now' },
      { label: '풀이 작성', state: '' },
      { label: '시각화', state: 'fail' },
    ]
    const w = mount(Stepper, { props: { steps, label: '진행 단계' } })
    const items = w.findAll('li')
    expect(w.get('ol').attributes('aria-label')).toBe('진행 단계')
    expect(items[0].classes()).toContain('done')
    expect(items[1].attributes('aria-current')).toBe('step')
    expect(items[0].attributes('aria-current')).toBeUndefined()
    expect(items[3].classes()).toContain('fail')
    expect(w.findAll('.bar')).toHaveLength(3)
    expect(items[2].text()).toBe('풀이 작성')
  })
})

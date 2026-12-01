import { mount } from '@vue/test-utils'
import { describe, it, expect } from 'vitest'
import Tabs from '../Tabs.vue'

const options = [
  { value: 'src', label: '문제 원문' },
  { value: 'code', label: '풀이 코드', count: 'JS' },
  { value: 'ex', label: '예제', count: 3 },
]

describe('Tabs', () => {
  it('links tab and tabpanel roles and renders the slot with the active value', () => {
    const w = mount(Tabs, {
      props: { modelValue: 'code', options },
      slots: { default: '<template #default="{ value }"><p>panel {{ value }}</p></template>' },
    })
    const tabs = w.findAll('[role=tab]')
    expect(w.find('[role=tablist]').exists()).toBe(true)
    expect(tabs).toHaveLength(3)
    expect(tabs[1].attributes('aria-selected')).toBe('true')
    expect(tabs[1].attributes('tabindex')).toBe('0')
    expect(tabs[0].attributes('tabindex')).toBe('-1')
    const panel = w.get('[role=tabpanel]')
    expect(panel.attributes('aria-labelledby')).toBe(tabs[1].attributes('id'))
    expect(panel.text()).toBe('panel code')
  })

  it('moves selection and focus with arrow keys and wraps at the ends', async () => {
    const w = mount(Tabs, { props: { modelValue: 'ex', options }, attachTo: document.body })
    const tabs = w.findAll('[role=tab]')
    await tabs[2].trigger('keydown', { key: 'ArrowRight' })
    expect(w.emitted('update:modelValue')[0]).toEqual(['src'])
    expect(document.activeElement).toBe(tabs[0].element)
    await tabs[2].trigger('keydown', { key: 'ArrowLeft' })
    expect(w.emitted('update:modelValue')[1]).toEqual(['code'])
    w.unmount()
  })
})

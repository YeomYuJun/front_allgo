import { mount } from '@vue/test-utils'
import { describe, it, expect } from 'vitest'
import StatusPill from '../StatusPill.vue'

describe('StatusPill', () => {
  it('renders slot text with the tone class', () => {
    const w = mount(StatusPill, { props: { tone: 'bad' }, slots: { default: '검증 불가' } })
    expect(w.text()).toBe('검증 불가')
    expect(w.classes()).toContain('bad')
  })

  it('defaults to the neutral tone', () => {
    const w = mount(StatusPill, { slots: { default: '대기' } })
    expect(w.classes()).toContain('neutral')
  })
})

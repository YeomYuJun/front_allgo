import { mount } from '@vue/test-utils'
import { describe, it, expect, vi, afterEach } from 'vitest'
import RangeField from '../RangeField.vue'

async function drag(w, values) {
  const input = w.get('input[type=range]')
  for (const v of values) {
    input.element.value = String(v)
    await input.trigger('input')
  }
  return input
}

describe('RangeField', () => {
  it('renders label and formatted value', () => {
    const w = mount(RangeField, { props: { modelValue: 1000, min: 100, max: 3000, label: 'Samples' } })
    expect(w.text()).toContain('Samples')
    expect(w.text()).toContain('1000')
  })

  it('emits update:modelValue as a number on input', async () => {
    const w = mount(RangeField, { props: { modelValue: 1000, min: 100, max: 3000, label: 'Samples' } })
    const input = w.get('input[type=range]')
    input.element.value = '1500'
    await input.trigger('input')
    expect(w.emitted('update:modelValue')[0]).toEqual([1500])
  })

  describe('commit="debounce"', () => {
    afterEach(() => { vi.useRealTimers() })

    it('collapses a drag into a single trailing emit', async () => {
      vi.useFakeTimers()
      const w = mount(RangeField, { props: { modelValue: 1, min: 1, max: 40, commit: 'debounce' } })
      await drag(w, [2, 3, 4, 5, 6])
      expect(w.emitted('update:modelValue')).toBeUndefined()
      vi.advanceTimersByTime(200)
      expect(w.emitted('update:modelValue')).toEqual([[6]])
    })

    it('shows the dragged value immediately while deferring the emit', async () => {
      vi.useFakeTimers()
      const w = mount(RangeField, { props: { modelValue: 1, min: 1, max: 40, label: 'N', commit: 'debounce' } })
      await drag(w, [7])
      expect(w.text()).toContain('7')
      expect(w.emitted('update:modelValue')).toBeUndefined()
    })

    it('commits immediately on change (drag end) without a duplicate trailing emit', async () => {
      vi.useFakeTimers()
      const w = mount(RangeField, { props: { modelValue: 1, min: 1, max: 40, commit: 'debounce' } })
      const input = await drag(w, [2, 3])
      await input.trigger('change')
      expect(w.emitted('update:modelValue')).toEqual([[3]])
      vi.advanceTimersByTime(500)
      expect(w.emitted('update:modelValue')).toEqual([[3]])
    })
  })

  describe('commit="change"', () => {
    it('emits only on change, never on input', async () => {
      const w = mount(RangeField, { props: { modelValue: 1, min: 1, max: 40, commit: 'change' } })
      const input = await drag(w, [2, 3, 4])
      expect(w.emitted('update:modelValue')).toBeUndefined()
      await input.trigger('change')
      expect(w.emitted('update:modelValue')).toEqual([[4]])
    })
  })

  it('follows the parent when modelValue changes externally', async () => {
    const w = mount(RangeField, { props: { modelValue: 1, min: 1, max: 40, label: 'N', commit: 'debounce' } })
    await drag(w, [9])
    await w.setProps({ modelValue: 20 })
    expect(w.text()).toContain('20')
    expect(w.get('input[type=range]').element.value).toBe('20')
  })
})

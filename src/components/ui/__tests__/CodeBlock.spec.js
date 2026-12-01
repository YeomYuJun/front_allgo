import { mount } from '@vue/test-utils'
import { describe, it, expect } from 'vitest'
import CodeBlock from '../CodeBlock.vue'

describe('CodeBlock', () => {
  it('numbers lines from startLine and highlights the given line', () => {
    const code = 'function f() {\r\n  return 1;\r\n}\n'
    const w = mount(CodeBlock, { props: { code, startLine: 47, highlight: 48 } })
    const rows = w.findAll('.l')
    expect(rows).toHaveLength(3)
    expect(rows.map((r) => r.get('.n').text())).toEqual(['47', '48', '49'])
    expect(rows[1].classes()).toContain('hl')
    expect(rows[1].attributes('aria-current')).toBe('true')
    expect(rows[0].classes()).not.toContain('hl')
  })

  it('renders code as text, not markup', () => {
    const w = mount(CodeBlock, { props: { code: '<script>alert(1)</script>' } })
    expect(w.find('script').exists()).toBe(false)
    expect(w.get('.t').text()).toBe('<script>alert(1)</script>')
  })
})

import { describe, it, expect } from 'vitest'
import { accent, accentA, resetTokenCache, tokenColor } from '../theme.js'

describe('theme', () => {
  it('falls back when the token is not defined and caches the value', () => {
    resetTokenCache()
    expect(accent()).toBe('#b6e33a')
    expect(tokenColor('--acc', '#123456')).toBe('#b6e33a')
  })

  it('re-reads tokens after resetTokenCache', () => {
    resetTokenCache()
    expect(tokenColor('--nope', '#111111')).toBe('#111111')
    resetTokenCache()
    expect(tokenColor('--nope', '#222222')).toBe('#222222')
  })

  it('accentA renders the accent as rgba with the given alpha', () => {
    resetTokenCache()
    expect(accentA(0.4)).toBe('rgba(182,227,58,0.4)')
  })
})

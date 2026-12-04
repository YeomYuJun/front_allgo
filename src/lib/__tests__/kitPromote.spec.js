import { describe, it, expect } from 'vitest'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { parse } from 'acorn'
import { findCustom, componentDraft, specDraft, writeDrafts } from '../../../scripts/kit-promote.mjs'

const CODE = "return [{ key: 'a', kind: 'text', x: box.x, y: box.y, text: String(value.value) }]"
const row = (id, custom, record = 'kit') => ({
  id,
  result: { record, artifacts: { composition: { scene: ["kit.custom('mask', { use: 'bits' })"], insertions: [], custom } } },
})
const results = { configs: [{ rows: [row('p1', [{ name: 'bits', code: CODE, why: '비트 칸' }]), row('p2', [], 'verbs')] }] }

describe('kit-promote', () => {
  it('finds the custom entry of a kit row by problem id and name', () => {
    expect(findCustom(results, 'p1', 'bits')).toMatchObject({ name: 'bits', code: CODE, scene: ["kit.custom('mask', { use: 'bits' })"] })
    expect(findCustom(results, 'p1', 'other')).toBeNull()
    expect(findCustom(results, 'p2', 'bits')).toBeNull()
  })

  it('writes a component draft that parses as a module with the model code as the draw body', () => {
    const src = componentDraft({ id: 'p1', name: 'bits', code: CODE, why: '비트 칸 */ 주석', scene: [] })
    expect(() => parse(src, { ecmaVersion: 'latest', sourceType: 'module' })).not.toThrow()
    expect(src).toContain(`function draw(value, box) {\n  ${CODE}\n}`)
    expect(src).toContain("name: 'bits'")
    expect(src).not.toContain('주석 */')
    expect(() => parse(specDraft({ name: 'bits' }), { ecmaVersion: 'latest', sourceType: 'module' })).not.toThrow()
  })

  it('writes both drafts under promote/ and refuses a bad name or a missing entry', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'kit-promote-'))
    try {
      const [comp, spec] = writeDrafts(dir, 'p1', 'bits', results)
      expect(comp).toBe(path.join(dir, 'promote', 'bits.js'))
      expect(readFileSync(spec, 'utf8')).toContain("import comp from '../bits.js'")
      expect(() => writeDrafts(dir, 'p1', '../x', results)).toThrow(/name must match/)
      expect(() => writeDrafts(dir, 'p1', 'nope', results)).toThrow(/no custom component/)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

// 패키지 경계 검사. 층은 trace -> scene -> render 순서이고 아래 층만 가져온다. gfx 는 render 만 가져온다.
// 패키지의 코드는 패키지 밖의 파일과 import.meta 를 쓰지 않는다(테스트 파일은 예외로 위 층을 가져올 수 있다).
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { COMPONENTS } from '../scene/registry.js'

const ROOT = path.resolve(__dirname, '..')
const LAYERS = ['trace', 'scene', 'render']
// 그래픽 기본 요소 층. render 만 가져올 수 있다
const GFX = 'gfx'
const BARE_OK = new Set(['acorn', 'three'])

function filesOf(dir) {
  const out = []
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === '__tests__' || e.name === 'node_modules') continue
    const p = path.join(dir, e.name)
    if (e.isDirectory()) out.push(...filesOf(p))
    else if (e.name.endsWith('.js')) out.push(p)
  }
  return out
}

function importsOf(text) {
  const out = []
  // import/export 문의 from(여러 줄이면 닫는 중괄호 줄), 부수 효과 import, 동적 import
  const re = /(?:^\s*(?:import|export)\b[^'"\n]*?\bfrom\s*|^\s*\}\s*from\s*|^\s*import\s+|\bimport\(\s*)['"]([^'"]+)['"]/gm
  let m
  while ((m = re.exec(text))) out.push(m[1])
  return out
}

describe('scenekit package boundary', () => {
  const violations = []
  for (const layer of LAYERS) {
    for (const file of filesOf(path.join(ROOT, layer))) {
      const text = fs.readFileSync(file, 'utf8')
      const rel = path.relative(ROOT, file).split(path.sep).join('/')
      const code = text.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n')
      if (/import\.meta/.test(code)) violations.push(`${rel}: import.meta`)
      for (const spec of importsOf(text)) {
        if (!spec.startsWith('.')) {
          const bare = spec.split('/')[0]
          if (!BARE_OK.has(bare)) violations.push(`${rel}: bare import ${spec}`)
          continue
        }
        const target = path.resolve(path.dirname(file), spec.split('?')[0])
        const t = path.relative(ROOT, target).split(path.sep).join('/')
        if (t.startsWith('..')) { violations.push(`${rel}: leaves the package (${spec})`); continue }
        const top = t.split('/')[0]
        if (top === GFX) { if (layer !== 'render') violations.push(`${rel}: ${layer} imports gfx (${spec})`); continue }
        const to = LAYERS.indexOf(top)
        if (to > LAYERS.indexOf(layer)) violations.push(`${rel}: ${layer} imports ${top} (${spec})`)
      }
    }
  }
  // gfx 는 three 와 gfx 안의 파일만 쓴다
  if (fs.existsSync(path.join(ROOT, GFX))) {
    for (const file of filesOf(path.join(ROOT, GFX))) {
      const text = fs.readFileSync(file, 'utf8')
      const rel = path.relative(ROOT, file).split(path.sep).join('/')
      for (const spec of importsOf(text)) {
        if (!spec.startsWith('.')) { if (spec.split('/')[0] !== 'three') violations.push(`${rel}: gfx bare import ${spec}`); continue }
        const t = path.relative(ROOT, path.resolve(path.dirname(file), spec.split('?')[0])).split(path.sep).join('/')
        if (t.split('/')[0] !== GFX) violations.push(`${rel}: gfx imports ${t} (${spec})`)
      }
    }
  }
  it('imports only go down the layers and stay inside the package', () => {
    expect(violations).toEqual([])
  })

  it('registry lists every file in scene/components', () => {
    const files = fs.readdirSync(path.join(ROOT, 'scene/components')).filter((f) => f.endsWith('.js')).map((f) => f.slice(0, -3)).sort()
    expect([...COMPONENTS.keys()].sort()).toEqual(files)
  })
})

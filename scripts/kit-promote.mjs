// 모델이 쓴 구성 요소(custom)의 승격 초안 도구. 평가 결과 폴더의 results.json 에서 문제 id 의 최종 구성이 쓴 custom 하나를 찾아
// <결과 폴더>/promote/<name>.js(구성 요소 틀에 모델 코드를 옮긴 초안)와 <name>.spec.js(테스트 초안)를 쓴다.
// 저장소의 packages/scenekit/scene/components/ 로 옮기는 것은 사람이 검토한 뒤 한다. Claude API 를 부르지 않는다.
// 사용법: node scripts/kit-promote.mjs <결과 폴더> <문제 id> <name>

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { kitCompositionOf } from './ai-replay.mjs'

// 초안 파일 이름과 구성 요소 이름으로 쓸 수 있는 name
export const PROMOTE_NAME = /^[A-Za-z][A-Za-z0-9_]{0,23}$/

/* results.json 의 모든 설정 행에서 문제 id 의 키트 기록 행이 쓴 custom 항목 { name, code, why } 를 찾는다. 없으면 null */
export function findCustom(results, id, name) {
  const configs = results && Array.isArray(results.configs) ? results.configs : []
  for (const cfg of configs) {
    for (const row of Array.isArray(cfg.rows) ? cfg.rows : []) {
      if (row.id !== id || !row.result || row.result.record !== 'kit') continue
      const c = kitCompositionOf(row.result)
      const hit = c && Array.isArray(c.custom) ? c.custom.find((x) => x && x.name === name) : null
      if (hit && typeof hit.code === 'string') return { ...hit, scene: c.scene.filter((s) => s.includes(`use: '${name}'`) || s.includes(`use: "${name}"`)) }
    }
  }
  return null
}

const comment = (s) => String(s || '').replace(/\s+/g, ' ').replace(/\*\//g, '* /').trim()

/* 구성 요소 초안(계약 4의 틀). 모델 코드는 draw(value, box) 의 본문으로 그대로 옮긴다 */
export function componentDraft({ id, name, code, why, scene }) {
  const indented = code.split('\n').map((l) => `  ${l}`).join('\n')
  return `// 승격 초안: 평가 문제 ${comment(id)} 의 custom 구성 요소 '${name}'. 검토한 뒤 packages/scenekit/scene/components/${name}.js 로 옮긴다.
// 모델이 적은 이유: ${comment(why)}
// 원래 구성 줄: ${comment((scene || []).join(' / ')) || '-'}
// 검토할 것: legacyType, 옵션(공통 옵션을 받을지), 색 이름, key 의 안정성, 노드 수, 빈 값 처리.

import { titleNodes } from '../common.js'
import { TITLE_H } from '../text.js'

/* 모델이 쓴 코드. value 는 { kind, value }, box 는 제목 아래 영역 { x, y, w, h }. 노드 배열을 돌려준다 */
function draw(value, box) {
${indented}
}

export default {
  name: '${name}',
  legacyType: null,
  area: 'main',
  weight: 3,
  options: { title: 'string', area: { enum: ['main', 'side'] } },
  fromValues(ref, opts, read) {
    const v = read(ref)
    if (!v) return { error: { code: 'BIND_MISSING', path: ref, detail: \`\${ref} has no recorded value\` } }
    return { value: v, title: opts.title || null, path: ref }
  },
  fromLegacy() { return null },
  build(props, box, env) {
    const out = titleNodes(props, box, env, '${name}')
    const area = { x: box.x, y: box.y + TITLE_H, w: box.w, h: Math.max(0, box.h - TITLE_H) }
    const nodes = draw(JSON.parse(JSON.stringify(props.value)), area)
    for (const n of Array.isArray(nodes) ? nodes : []) {
      const at = n.src && n.src.at !== undefined ? n.src.at : null
      out.push({ ...n, key: env.key('n', n.key), src: { name: props.path, at } })
    }
    return out
  },
}
`
}

/* 테스트 초안. packages/scenekit/scene/components/__tests__/ 에 둘 때의 상대 경로로 import 한다 */
export function specDraft({ name }) {
  return `// 승격 초안 ${name} 의 테스트. 검토한 뒤 packages/scenekit/scene/components/__tests__/${name}.spec.js 로 옮긴다.
// VALUE 에 평가 결과의 기록 값({ kind, value })을 넣으면 노드 검사가 돈다.

import { describe, it, expect } from 'vitest'
import comp from '../${name}.js'
import { checkScene } from '../../node.js'
import { makeEnv } from '../../registry.js'

const VALUE = null

describe('${name} component draft', () => {
  it('reports BIND_MISSING when the path has no value', () => {
    expect(comp.fromValues('x', {}, () => undefined).error.code).toBe('BIND_MISSING')
  })

  it.skipIf(!VALUE)('builds valid nodes inside the box', () => {
    const props = comp.fromValues('x', { title: '${name}' }, () => VALUE)
    const box = { x: 10, y: 10, w: 400, h: 300 }
    const nodes = comp.build(props, box, makeEnv(0))
    expect(checkScene(nodes)).toEqual([])
  })
})
`
}

/* 초안 두 파일을 쓴다. 반환: 쓴 파일 경로 [component, spec] */
export function writeDrafts(outDir, id, name, results) {
  if (!PROMOTE_NAME.test(name)) throw new Error(`name must match ${PROMOTE_NAME.source}`)
  const hit = findCustom(results, id, name)
  if (!hit) throw new Error(`no custom component '${name}' in the kit composition of ${id}`)
  const dir = path.join(outDir, 'promote')
  mkdirSync(dir, { recursive: true })
  const comp = path.join(dir, `${name}.js`)
  const spec = path.join(dir, `${name}.spec.js`)
  writeFileSync(comp, componentDraft({ id, name, code: hit.code, why: hit.why, scene: hit.scene }), 'utf8')
  writeFileSync(spec, specDraft({ name }), 'utf8')
  return [comp, spec]
}

async function main() {
  const [dirArg, id, name] = process.argv.slice(2)
  if (!dirArg || !id || !name) throw new Error('usage: node scripts/kit-promote.mjs <results folder> <problem id> <name>')
  const outDir = path.resolve(dirArg)
  const file = path.join(outDir, 'results.json')
  if (!existsSync(file)) throw new Error(`${file} not found`)
  const results = JSON.parse(readFileSync(file, 'utf8').replace(/^﻿/, ''))
  for (const f of writeDrafts(outDir, id, name, results)) console.log(f)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e.message)
    process.exit(1)
  })
}

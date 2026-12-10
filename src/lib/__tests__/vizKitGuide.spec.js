// AI 가이드(allgomath-ai 의 skills/viz-kit/SKILL.md)의 구성 요소 표가 프런트 등록부와 같은지 본다.
// 가이드는 이 저장소 밖에 있다. 경로는 환경 변수 VIZ_KIT_SKILL, 없으면 워크스페이스의 allgomath-ai 를 찾는다.
// 파일이 없으면(CI 등) 건너뛰고, 건너뛴 것이 테스트 이름에 드러난다.
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { COMPONENTS } from '@allgomath/scenekit/scene/registry.js'
import { LINE_OPTIONS } from '@allgomath/scenekit/scene/compose.js'
import { COMMON_OPTIONS, DEPTH_OPTIONS } from '@allgomath/scenekit/scene/common.js'

function findGuide() {
  const env = process.env.VIZ_KIT_SKILL
  if (env) return fs.existsSync(env) ? env : null
  const rel = path.join('allgomath-ai', 'skills', 'viz-kit', 'SKILL.md')
  // 저장소 체크아웃(front_allgo)은 한 단계 위, 워크트리(wt/<이름>)는 두 단계 위가 워크스페이스다
  for (const up of ['..', path.join('..', '..')]) {
    const p = path.resolve(process.cwd(), up, rel)
    if (fs.existsSync(p)) return p
  }
  return null
}

/* 괄호 안(중첩 포함)을 지운 글 */
function dropParens(text) {
  let depth = 0, out = ''
  for (const ch of text) {
    if (ch === '(') depth++
    else if (ch === ')') depth = Math.max(0, depth - 1)
    else if (depth === 0) out += ch
  }
  return out
}

/* 옵션 칸에서 옵션 이름: 괄호 밖의 `name` 또는 `name: 값` */
export function optionNames(cell) {
  const names = new Set()
  for (const m of dropParens(cell).matchAll(/`([^`]+)`/g)) {
    const head = m[1].split(':')[0].trim()
    if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(head)) names.add(head)
  }
  return names
}

/* 머리줄이 header 로 시작하는 첫 표의 행들(칸 배열) */
function tableAfter(text, header) {
  const lines = text.replace(/\r/g, '').split('\n')
  const at = lines.findIndex((l) => l.startsWith(header))
  if (at < 0) return []
  const rows = []
  for (let i = at + 2; i < lines.length && lines[i].startsWith('|'); i++) {
    rows.push(lines[i].slice(1, -1).split(/(?<!\\)\|/).map((c) => c.trim()))
  }
  return rows
}

export function parseGuide(text) {
  const components = new Map()
  for (const [name, , options] of tableAfter(text, '| component | first argument | options |')) components.set(name, optionNames(options))
  const common = new Set(tableAfter(text, '| option | form | meaning |').map(([name]) => name))
  return { components, common }
}

const sorted = (xs) => [...xs].sort()
const guidePath = findGuide()

describe.skipIf(!guidePath)(`viz-kit guide matches the component registry${guidePath ? '' : ' (skipped: SKILL.md not found, set VIZ_KIT_SKILL)'}`, () => {
  const guide = guidePath ? parseGuide(fs.readFileSync(guidePath, 'utf8')) : null

  it('lists the same components', () => {
    expect(sorted(guide.components.keys())).toEqual(sorted(COMPONENTS.keys()))
  })

  it('lists the same options for every component', () => {
    const diff = []
    for (const [name, comp] of COMPONENTS) {
      const want = sorted(Object.keys(comp.options || {}))
      const got = sorted(guide.components.get(name) || [])
      if (JSON.stringify(want) !== JSON.stringify(got)) diff.push({ name, missing: want.filter((k) => !got.includes(k)), extra: got.filter((k) => !want.includes(k)) })
    }
    expect(diff).toEqual([])
  })

  it('describes every common, depth and line option in the common options table', () => {
    const want = [...Object.keys(COMMON_OPTIONS), ...Object.keys(DEPTH_OPTIONS), ...Object.keys(LINE_OPTIONS)]
    expect(want.filter((k) => !guide.common.has(k))).toEqual([])
  })
})

describe('viz-kit guide parser', () => {
  it('reads option names outside parentheses', () => {
    expect(sorted(optionNames("`title`, `heapArray: true` (the first `x` is a list), `walls` (path; `true`, `'#'`)"))).toEqual(['heapArray', 'title', 'walls'])
  })
})

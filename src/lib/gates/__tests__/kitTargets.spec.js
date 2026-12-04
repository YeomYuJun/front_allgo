// 평가 세트 문제 파일의 dryRun 이 키트 게이트와 기존 게이트 C 를 통과하는지 확인한다.
// 문제 파일은 저장소 밖에 있어 AGM_KIT_PROBLEMS_DIR 에 폴더를 주었을 때만 돈다.
// 예: $env:AGM_KIT_PROBLEMS_DIR = "D:\allgomath-project\eval-set\problems"; npx vitest run src/lib/gates/__tests__/kitTargets.spec.js

import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it, expect } from 'vitest'
import { runKitGate } from '../kitGate.js'
import { runTraceGate } from '../traceGate.js'
import { fakeRun } from './fakeSandbox.js'

const DIR = process.env.AGM_KIT_PROBLEMS_DIR || ''

// 서버가 계획의 주 유형으로 봉투에 넣는 required. allgomath-ai skills/viz-guide/categories/<id>.md 의 requiredViews 와 같다
const REQUIRED = {
  'grid-search': [{ role: 'grid', types: ['array2d'] }],
  stack: [{ role: 'stack', types: ['stack'] }],
  'range-tree': [{ role: 'tree', types: ['array1d', 'map'] }],
}

function problems() {
  if (!DIR) return []
  return readdirSync(DIR)
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(readFileSync(path.join(DIR, f), 'utf8').replace(/^\uFEFF/, '')))
    .filter((p) => p.dryRun && p.dryRun.composition)
}

describe.skipIf(!DIR)('dryRun compositions of the eval set', () => {
  const list = problems()

  it('has problems with a composition', () => {
    expect(list.length).toBeGreaterThan(0)
  })

  for (const p of list) {
    it(`${p.id}: composition passes the kit gate`, async () => {
      const d = p.dryRun
      const required = REQUIRED[d.plan.categories[0]]
      expect(required).toBeDefined()
      const g = await runKitGate({
        solutionCode: d.solution.code, plan: d.plan, composition: d.composition, required,
        examples: p.samples, run: fakeRun,
      })
      expect(g.failed, JSON.stringify(g.repair)).toBeNull()
      expect(g.scene).toEqual(d.composition.scene)
      expect(g.viewStats[0].views.every((v) => v.changes >= 1)).toBe(true)
    })

    it(`${p.id}: verb insertions pass gate C`, async () => {
      const d = p.dryRun
      const g = await runTraceGate({ solutionCode: d.solution.code, plan: d.plan, insertions: d.insertions, examples: p.samples, run: fakeRun })
      expect(g.failed, JSON.stringify(g.repair)).toBeNull()
    })
  }
})

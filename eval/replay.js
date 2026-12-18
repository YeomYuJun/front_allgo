// 저장 결과 재실행 페이지. 결과 행에서 꺼낸 풀이, 계획, 삽입 목록으로 게이트 C 를 다시 돌리고
// 등록된 렌더러마다 정해진 프레임을 PNG(data URL)로 그려 돌려준다. scripts/ai-replay.mjs 가 window.__agmReplay 를 부른다.

import '../src/assets/css/tokens.css'
import '../src/assets/css/fonts.css'
import { createSandboxRunner } from '../src/lib/sandbox/host.js'
import { runTraceGate } from '../src/lib/gates/traceGate.js'
import { runKitGate } from '../src/lib/gates/kitGate.js'
import { createGenericRenderer } from '@allgomath/scenekit/render/legacy/genericRenderer.js'
import { createKitRenderer, createAutoRenderer } from '@allgomath/scenekit/render/kitRenderer.js'
import { sceneMetrics } from '@allgomath/scenekit/render/metrics.js'
import { bg } from '../src/lib/theme.js'
import { setDirect, directSetting } from '@allgomath/scenekit/scene/direct.js'

// 연출 설정은 주소의 ?direct= 로 받는다
setDirect(directSetting(import.meta.env.VITE_AI_DIRECT, location.search, true) === 'on')

const runner = createSandboxRunner()

// 렌더러 등록표. 이름 -> frameLab renderer 계약({ draw(ctx, view), stat(view) })을 만드는 함수.
// sceneAt(k) 가 있는 렌더러는 그린 장면의 지표(캔버스 밖 노드 수, 겹친 글자 상자 수)도 낸다
const RENDERERS = {
  legacy: () => createGenericRenderer(),
  kit: () => createKitRenderer(),
  // 3차원 무대(높이 배수 1)와 높이 배수 0 의 무대. 비동기로 그린다(drawStageFrames)
  stage: () => createAutoRenderer('kit', { mode: '3d', depth: 1 }),
  stage0: () => createAutoRenderer('kit', { mode: '3d', depth: 0 }),
}
// 키트 기록(record 'kit')을 그릴 수 있는 렌더러
const KIT_CAPABLE = new Set(['kit', 'stage', 'stage0'])
// 무대 렌더러: 렌더러 초기화와 움직임이 끝날 때까지 기다린 뒤 뜬다
const STAGE = new Set(['stage', 'stage0'])
const STAGE_WAIT_MS = 10000

const DETAIL_MAX = 1500

function clip(x) {
  let s
  try {
    s = JSON.stringify(x)
  } catch {
    s = String(x)
  }
  return s && s.length > DETAIL_MAX ? s.slice(0, DETAIL_MAX) : s
}

// 게이트 결과 요약: 실패 검사 이름, 잘라 낸 detail, 제외 예제, 예제별 프레임 수
function gateSummary(g) {
  return {
    ok: !!g.ok,
    failed: g.failed || null,
    failedChecks: (g.checks || []).filter((c) => !c.ok).map((c) => ({ check: c.check, detail: clip(c.detail) })),
    excluded: g.excluded || [],
    ran: (g.checks || []).map((c) => c.check),
    frames: (g.envelopes || []).map((e) => e.frames.length),
  }
}

/*
 * 봉투 하나를 렌더러로 heads 위치마다 그려 data URL 목록을 만든다. 배경은 테마 bg 로 채운다.
 * 위치마다 렌더러를 새로 만들어 전환 없이 그 프레임의 장면만 그린다. input 은 view.input(키트 기록이면 { record, composition }).
 */
function drawFrames(envelope, makeRenderer, heads, W, H, input) {
  const canvas = document.getElementById('replay-canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')
  const frames = envelope.frames || []
  const meta = envelope.meta || {}
  return heads.map((head) => {
    const renderer = makeRenderer()
    const view = { meta, frames, head, phase: head >= frames.length ? 'done' : 'run', W, H, input: input || null, speed: 1, playing: false }
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.fillStyle = bg()
    ctx.fillRect(0, 0, W, H)
    renderer.draw(ctx, view)
    const out = { head, png: canvas.toDataURL('image/png') }
    if (typeof renderer.sceneAt === 'function') out.metrics = sceneMetrics(renderer.sceneAt(head), W, H)
    return out
  })
}

const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()))

/*
 * drawFrames 의 3차원 무대판. 재생 캔버스와 그 위에 겹치는 무대 캔버스를 W x H 상자에 놓고,
 * 위치마다 렌더러를 새로 만들어 무대가 멈출 때(info().settled)까지 매 프레임 그린 뒤 상자를 PNG 로 뜬다.
 * 뜨는 것은 scripts/ai-replay.mjs 가 넣어 둔 window.agmShot(상자 id)(Playwright 스크린숏)이다. WebGPU 캔버스는 drawImage 로 읽으면 비어 있다.
 * 무대로 그리지 못하면(WebGL2 도 없음) 그 위치는 { error } 다. 위치마다 settled(멈춘 뒤 떴는지)와 backend(무대가 쓴 백엔드)를 싣는다.
 */
async function drawStageFrames(envelope, makeRenderer, heads, W, H, input) {
  const box = document.createElement('div')
  box.id = 'replay-stage'
  box.style.cssText = `position:relative;width:${W}px;height:${H}px;background:${bg()}`
  const host = document.createElement('canvas')
  host.width = W
  host.height = H
  host.style.cssText = `display:block;width:${W}px;height:${H}px`
  box.appendChild(host)
  document.body.appendChild(box)
  const ctx = host.getContext('2d')
  const frames = envelope.frames || []
  const meta = envelope.meta || {}
  const out = []
  let backend = null
  try {
    for (const head of heads) {
      const renderer = makeRenderer()
      const view = { meta, frames, head, phase: head >= frames.length ? 'done' : 'run', W, H, input: input || null, speed: 1, playing: false }
      const t0 = performance.now()
      let settled = false
      while (performance.now() - t0 < STAGE_WAIT_MS) {
        ctx.setTransform(1, 0, 0, 1, 0, 0)
        ctx.clearRect(0, 0, W, H)
        renderer.draw(ctx, view)
        const info = renderer.info()
        if (info && info.backend) backend = info.backend
        if (info && info.settled && info.plates > 0) { settled = true; break }
        await nextFrame()
      }
      // 마지막으로 그린 그림이 화면에 나간 뒤 뜬다
      await nextFrame()
      await nextFrame()
      const gl = box.querySelector('canvas.sk-stage')
      const item = { head, settled, backend }
      if (renderer.current() !== 'stage' || !gl) item.error = `not drawn on the stage (${renderer.current()})`
      else if (typeof window.agmShot !== 'function') item.error = 'no window.agmShot'
      else {
        item.png = await window.agmShot(box.id)
        item.metrics = sceneMetrics(renderer.sceneAt(head), W, H)
      }
      renderer.dispose()
      out.push(item)
    }
  } finally {
    box.remove()
  }
  return { frames: out, backend }
}

/*
 * job: { solutionCode, plan, insertionsList: [{ ver, data }], examples, seed, renderers, fracs, W, H }
 * 키트 기록이면 insertionsList 대신 { record: 'kit', composition, required, ir } 를 받아 runKitGate 를 한 번 돌린다(ir 가 없으면 불변식은 예제만 검사).
 * 키트 기록이 통과하면 결과의 claims 에 게이트가 거른 불변식({ kept, dropped, inputs } 또는 null)을 싣는다.
 * 기존 기록은 insertionsList 를 앞에서부터 시도해 게이트 C 를 처음 통과한 목록을 쓴다.
 * 통과한 봉투 중 프레임이 있는 첫 예제를 그린다. 키트 기록은 키트 렌더러에 { record, composition } 을 넘기고,
 * 키트 기록을 그릴 수 없는 렌더러(legacy)의 칸은 { na: true } 다.
 * 프레임 위치는 fracs 비율에 프레임 수를 곱해 반올림하고 1 이상으로 둔다.
 */
async function replayRow(job) {
  const attempts = []
  let gate = null
  let used = null
  let input = null
  let claims = null
  if (job.record === 'kit') {
    const g = await runKitGate({
      solutionCode: job.solutionCode, plan: job.plan, composition: job.composition, required: job.required || [],
      examples: job.examples, run: runner.run, ir: job.ir || null, seed: job.seed,
      // 모델이 쓴 구성 요소가 있는 구성은 그것을 받아 다시 만든다(설정과 무관하게 저장된 결과를 재현한다)
      custom: Array.isArray(job.composition.custom) && job.composition.custom.length > 0,
    })
    attempts.push({ ver: 'kit', gate: gateSummary(g) })
    if (g.ok) {
      gate = g
      claims = g.claims || null
      used = 'kit'
      input = { record: 'kit', composition: { ...job.composition, scene: g.scene } }
    }
  } else {
    for (const ins of job.insertionsList) {
      const g = await runTraceGate({
        solutionCode: job.solutionCode, plan: job.plan, insertions: ins.data, examples: job.examples, run: runner.run, seed: job.seed,
      })
      attempts.push({ ver: ins.ver, gate: gateSummary(g) })
      if (g.ok) { gate = g; used = ins.ver; break }
    }
  }
  if (!gate) return { ok: false, used: null, attempts }
  const envelope = gate.envelopes.find((e) => e.frames.length > 0) || gate.envelopes[0]
  if (!envelope) return { ok: true, used, attempts, claims, envelope: null, images: {} }
  const total = envelope.frames.length
  const heads = job.fracs.map((f) => Math.max(1, Math.min(total, Math.round(f * total))))
  await document.fonts.ready
  const images = {}
  for (const name of job.renderers) {
    const make = RENDERERS[name]
    if (!make) { images[name] = { error: `unknown renderer ${name}` }; continue }
    if (input && !KIT_CAPABLE.has(name)) { images[name] = { na: true }; continue }
    try {
      if (STAGE.has(name)) {
        const r = await drawStageFrames(envelope, make, heads, job.W, job.H, input)
        images[name] = r.frames
        continue
      }
      images[name] = drawFrames(envelope, make, heads, job.W, job.H, input)
    } catch (e) {
      images[name] = { error: String(e && e.message) }
    }
  }
  return { ok: true, used, attempts, claims, envelope, envelopes: gate.envelopes, scene: input ? input.composition.scene : null, heads, images }
}

/*
 * 저장한 실행 기록(AI Problem Lab 의 "실행 기록 파일로 저장")의 봉투 하나를 게이트 없이 그대로 그린다.
 * job: { envelope, input: { record, composition } | null, renderers, heads, W, H }. 반환: { images: { 이름: [{ head, png } | { error }] } }
 */
async function drawRecord(job) {
  await document.fonts.ready
  const images = {}
  for (const name of job.renderers) {
    const make = RENDERERS[name]
    if (!make) { images[name] = { error: `unknown renderer ${name}` }; continue }
    if (job.input && job.input.record === 'kit' && !KIT_CAPABLE.has(name)) { images[name] = { na: true }; continue }
    try {
      images[name] = STAGE.has(name)
        ? (await drawStageFrames(job.envelope, make, job.heads, job.W, job.H, job.input)).frames
        : drawFrames(job.envelope, make, job.heads, job.W, job.H, job.input)
    } catch (e) {
      images[name] = { error: String(e && e.message) }
    }
  }
  return { images }
}

window.__agmReplay = { ready: true, renderers: Object.keys(RENDERERS), replayRow, drawRecord }

// 모델이 쓴 구성 요소(kit.custom). 구성 줄 kit.custom('<경로>', { use, title, area }) 이 응답의 custom[].code 로 그린다.
// 코드는 sandbox 실행 함수 run 으로만 실행하고(메인 스레드에서 실행하지 않는다), 메인 스레드는 돌아온 노드를 검사해 둔다.
// 등록부(components/) 밖에 두어 설정이 꺼져 있으면 구성 검사기가 kit.custom 을 모르는 이름(SCENE_CALL)으로 본다.

import { parse } from 'acorn'
import { createReplay } from '../tracer/replay.js'
import { TITLE_H } from '../traceViews/style.js'
import { getComponent, makeReader } from './registry.js'
import { parseLine } from './compose.js'
import { layoutBoxes } from './layout.js'
import { titleNodes } from './common.js'
import { checkNode, pickNodeFields } from './core/node.js'

// 봉투마다 노드를 미리 만드는 프레임 수(프레임 0 부터). 그 뒤 프레임은 제목과 빈 안내로 그린다
export const CUSTOM_FRAMES = 600
// 호출 한 번이 돌려줄 수 있는 노드 수
export const CUSTOM_NODES = 2000
// 구성 줄 하나, 봉투 하나의 sandbox 실행 시간 제한
export const CUSTOM_TIMEOUT_MS = 5000
// sandbox 로 보내는 값 묶음(JSON)의 최대 길이
export const CUSTOM_INPUT_MAX = 4 * 1024 * 1024
// 노드를 만들 때의 기준 캔버스. 그린 상자로 옮길 때 이 캔버스에서 그 줄이 받는 상자를 기준으로 비율을 잰다
export const REF_W = 800
export const REF_H = 480

export { CUSTOM_SETTINGS, setCustomSetting, resolveCustom, customEnabled } from './customSetting.js'

const POS_X = ['x', 'x1', 'x2', 'cx']
const POS_Y = ['y', 'y1', 'y2', 'cy']
const SCALE_MIN = ['r', 'radius', 'size']

/* 미리 만든 노드 하나를 기준 상자 ref 에서 그릴 상자 area 로 옮긴다. key 는 env.key('custom', 모델 key), src 는 경로로 채운다 */
function placeNode(n, ref, area, env, path) {
  const sx = ref.w > 0 ? area.w / ref.w : 1
  const sy = ref.h > 0 ? area.h / ref.h : 1
  const s = Math.min(sx, sy)
  const out = { ...n, key: env.key('custom', n.key), src: { name: path, at: n.at === undefined ? null : n.at } }
  delete out.at
  for (const f of POS_X) if (typeof n[f] === 'number') out[f] = area.x + (n[f] - ref.x) * sx
  for (const f of POS_Y) if (typeof n[f] === 'number') out[f] = area.y + (n[f] - ref.y) * sy
  if (typeof n.w === 'number') out.w = n.w * sx
  if (typeof n.h === 'number') out.h = n.h * sy
  for (const f of SCALE_MIN) if (typeof n[f] === 'number') out[f] = n[f] * s
  if (Array.isArray(n.points)) out.points = n.points.map(([x, y]) => [area.x + (x - ref.x) * sx, area.y + (y - ref.y) * sy])
  return out
}

/* 제목 아래 그리기 영역 */
function innerBox(box) {
  return { x: box.x, y: box.y + TITLE_H, w: box.w, h: Math.max(0, box.h - TITLE_H) }
}

export const customComponent = {
  name: 'custom',
  legacyType: null,
  area: 'main',
  weight: 3,
  options: { use: 'string', title: 'string', area: { enum: ['main', 'side'] } },
  // 구성 검사(sceneBind)용. 경로에 값이 있으면 그 값을 돌려준다. 그림은 미리 만든 노드로 그린다(customProps)
  fromValues(ref, opts, read) {
    const v = read(ref)
    if (!v) return { error: { code: 'BIND_MISSING', path: ref, detail: `${ref} has no recorded value` } }
    return { value: v, title: opts.title || null }
  },
  fromLegacy() { return null },
  // props: customProps 의 반환({ nodes, ref, path, title, use })
  build(props, box, env) {
    const out = titleNodes({ title: props.title }, box, env, props.use || 'custom')
    if (!Array.isArray(props.nodes) || !props.ref) return out
    const area = innerBox(box)
    for (const n of props.nodes) out.push(placeNode(n, props.ref, area, env, props.path))
    return out
  },
}

/* 구성 요소 조회. enabled 가 거짓이면 custom 을 모르는 이름으로 본다 */
export function customLookup(enabled) {
  return (name) => (name === 'custom' ? (enabled ? customComponent : null) : getComponent(name))
}

/* 렌더러가 줄 line 의 프레임 k 에 쓸 props. 미리 만든 노드가 없으면 { error } */
export function customProps(meta, line, k, title) {
  const s = meta && meta.custom ? meta.custom[line] : null
  const nodes = s && Array.isArray(s.frames) ? s.frames[k] : null
  if (!nodes) return { error: { code: 'CUSTOM_NONE', path: s ? s.path : null, detail: 'no prebuilt nodes at this frame' } }
  return { nodes, ref: s.box, path: s.path, title, use: s.use }
}

/* custom 코드(함수 본문)가 파싱되는지. 실행하지 않는다. 틀리면 문장, 맞으면 null */
export function customSyntax(code) {
  if (typeof code !== 'string' || !code.trim()) return 'code must be a non-empty function body'
  try {
    const ast = parse(`(function (value, box) {\n${code}\n})`, { ecmaVersion: 'latest', sourceType: 'script' })
    const st = ast.body.length === 1 ? ast.body[0] : null
    if (!st || st.type !== 'ExpressionStatement' || st.expression.type !== 'FunctionExpression') return 'code must be one function body'
  } catch (e) {
    return `code does not parse: ${e.message}`
  }
  if (/\bawait\b|\byield\b/.test(code)) return 'code must be synchronous'
  return null
}

/* 구성 줄들이 기준 캔버스에서 받는 그리기 영역(제목 아래, 원점 0). lines: [{ line, opts, comp }] (구성 줄 순서) */
export function refBoxes(lines) {
  const boxes = layoutBoxes(lines.map((l) => ({ area: (l.opts && l.opts.area) || l.comp.area, weight: l.comp.weight, cap: typeof l.comp.cap === 'function' ? l.comp.cap({ arg: l.arg }) : null })), REF_W, REF_H)
  return boxes.map((b) => (b ? { x: 0, y: 0, w: b.w, h: Math.max(0, b.h - TITLE_H) } : { x: 0, y: 0, w: 0, h: 0 }))
}

// sandbox 에서 도는 고정 드라이버. stdin 의 { body, values, box, max } 를 받아 값마다 함수를 한 번 부르고 결과를 __custom 으로 넘긴다
export const CUSTOM_DRIVER = [
  "const p = JSON.parse(require('fs').readFileSync(0, 'utf8'))",
  'let fn = null',
  "try { fn = new Function('value', 'box', p.body) } catch (e) { __custom({ results: null, error: String(e && e.message) }) }",
  'if (fn) {',
  '  const results = []',
  '  for (const v of p.values) {',
  '    let r',
  '    try { r = fn(JSON.parse(JSON.stringify(v)), Object.assign({}, p.box)) } catch (e) { results.push({ error: String((e && e.message) || e).slice(0, 200) }); continue }',
  "    if (!Array.isArray(r)) { results.push({ error: 'must return an array of nodes' }); continue }",
  "    if (r.length > p.max) { results.push({ error: 'returned ' + r.length + ' nodes, at most ' + p.max }); continue }",
  "    try { results.push(JSON.parse(JSON.stringify(r))) } catch (e) { results.push({ error: 'nodes are not plain data: ' + String(e && e.message) }) }",
  '  }',
  '  __custom({ results })',
  '}',
].join('\n')

export const CUSTOM_PRELUDE = 'let out = null\nreturn { globals: { __custom: (v) => { out = v } }, collect: () => out }'

const isScalar = (v) => v === null || typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean'

/*
 * 호출 한 번의 결과를 검사한다. 모르는 필드는 버리고, 숫자 key 는 문자열로 바꾸고, src.at 은 스칼라만 at 으로 남긴다.
 * 반환: { nodes } 또는 { error: 문장 }
 */
export function cleanNodes(res) {
  if (res && !Array.isArray(res) && typeof res === 'object' && typeof res.error === 'string') return { error: `code threw or returned a bad value: ${res.error}` }
  if (!Array.isArray(res)) return { error: 'must return an array of nodes' }
  if (res.length > CUSTOM_NODES) return { error: `returned ${res.length} nodes, at most ${CUSTOM_NODES}` }
  const nodes = []
  const seen = new Set()
  for (const raw of res) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { error: 'each node must be an object' }
    const n = pickNodeFields(raw)
    if (typeof n.key === 'number' && Number.isFinite(n.key)) n.key = String(n.key)
    const at = n.src && typeof n.src === 'object' && isScalar(n.src.at) ? n.src.at : null
    delete n.src
    if (n.closed !== undefined) n.closed = !!n.closed
    const bad = checkNode(n)
    if (bad.length) return { error: `node ${n.key ?? '?'}: ${bad[0].code} ${bad[0].detail}` }
    if (seen.has(n.key)) return { error: `node ${n.key}: NODE_DUP duplicate key` }
    seen.add(n.key)
    n.at = at
    nodes.push(n)
  }
  return { nodes }
}

/*
 * 봉투 하나의 custom 줄 노드를 미리 만든다.
 * lines: 구성 줄 전체 [{ line, name, arg, opts, comp }](구성 줄 순서, 배치 계산에 쓴다). custom: 응답의 custom 목록.
 * 반환: { scenes, violations }. scenes 는 { [line]: { box, path, use, frames, built, total } } 이고 frames[k] 는 노드 배열 또는 null(값 없음, 만들지 않은 프레임).
 * built 는 만든 마지막 프레임 번호, total 은 봉투의 프레임 수다. 위반은 { code: 'CUSTOM_BUILD', line, example, frame, message }
 */
export async function buildCustomScenes({ env, lines, custom, run, seed = 'custom' }) {
  const targets = lines.filter((l) => l.name === 'custom')
  if (!targets.length) return { scenes: null, violations: [] }
  const byName = new Map((Array.isArray(custom) ? custom : []).filter((c) => c && typeof c.name === 'string').map((c) => [c.name, c]))
  const boxes = refBoxes(lines)
  const replay = createReplay(env)
  const last = Math.min(replay.total, CUSTOM_FRAMES)
  const example = env.meta && Number.isInteger(env.meta.sample) ? env.meta.sample : null
  // 줄마다 서로 다른 값만 모은다. index[k] 는 프레임 k 의 값 번호(값이 없으면 -1).
  // replay.at 은 같은 값 저장소 객체를 다시 쓰므로 프레임마다 그 자리에서 읽는다
  const perLine = targets.map(() => ({ values: [], seen: new Map(), index: [] }))
  for (let k = 0; k <= last; k++) {
    const read = makeReader(replay.at(k).values)
    targets.forEach((l, j) => {
      const acc = perLine[j]
      const v = read(l.arg)
      if (!v) { acc.index.push(-1); return }
      const s = JSON.stringify(v)
      if (!acc.seen.has(s)) { acc.seen.set(s, acc.values.length); acc.values.push(JSON.parse(s)) }
      acc.index.push(acc.seen.get(s))
    })
  }
  const scenes = {}
  const violations = []
  for (const [j, l] of targets.entries()) {
    const bad = (frame, message) => violations.push({ code: 'CUSTOM_BUILD', line: l.line, example, frame, message })
    const use = l.opts && l.opts.use
    const entry = byName.get(use)
    if (!entry) { bad(null, `no custom component named '${use}'`); continue }
    const syntax = customSyntax(entry.code)
    if (syntax) { bad(null, syntax); continue }
    const { values, index } = perLine[j]
    const box = boxes[l.line] || { x: 0, y: 0, w: 0, h: 0 }
    const stdin = JSON.stringify({ body: entry.code, values, box, max: CUSTOM_NODES })
    if (stdin.length > CUSTOM_INPUT_MAX) { bad(null, `the recorded values of ${l.arg} are too large to send (${stdin.length} chars)`); continue }
    const r = await run('js', { code: CUSTOM_DRIVER, stdin, timeoutMs: CUSTOM_TIMEOUT_MS, seed, prelude: CUSTOM_PRELUDE })
    const extra = r && r.extra && typeof r.extra === 'object' ? r.extra : null
    const results = extra && Array.isArray(extra.results) ? extra.results : null
    if (!r || r.status !== 'ok' || !results || results.length !== values.length) {
      const why = r && r.status === 'timeout' ? `timed out after ${CUSTOM_TIMEOUT_MS}ms`
        : (extra && (extra.error || extra.collectError)) || (r && r.error && r.error.message) || `sandbox ${r ? r.status : 'failed'}`
      bad(null, String(why).slice(0, 300))
      continue
    }
    const built = []
    let failed = false
    for (let i = 0; i < results.length; i++) {
      const c = cleanNodes(results[i])
      if (c.error) { bad(index.indexOf(i), c.error); failed = true; break }
      built.push(c.nodes)
    }
    if (failed) continue
    scenes[l.line] = { box, path: l.arg, use, frames: index.map((i) => (i < 0 ? null : built[i])), built: last, total: replay.total }
  }
  return { scenes, violations }
}

/*
 * 게이트를 통과한 구성으로 새 봉투(직접 입력 재생)의 custom 노드를 만들어 env.meta.custom 에 둔다.
 * custom 이 없으면 아무것도 하지 않는다. 반환: 위반 목록(실패하면 meta.custom 을 두지 않고 그 줄은 빈 안내로 그린다)
 */
export async function attachCustomScenes({ env, composition, run, seed = 'custom' }) {
  const custom = composition && Array.isArray(composition.custom) ? composition.custom : []
  const scene = composition && Array.isArray(composition.scene) ? composition.scene : []
  if (!custom.length || !scene.length) return []
  const lookup = customLookup(true)
  let lines
  try {
    lines = scene.map((text, line) => {
      const p = parseLine(text)
      const comp = lookup(p.name)
      if (!comp) throw new Error(`unknown component ${p.name}`)
      return { line, name: p.name, arg: p.arg, opts: p.opts, comp }
    })
  } catch {
    return []
  }
  const b = await buildCustomScenes({ env, lines, custom, run, seed })
  if (!b.violations.length && b.scenes) env.meta.custom = b.scenes
  return b.violations
}

// 시각화 키트의 구성 줄을 면 하나에 그린다. 키트의 장면 노드와 전환, 히트 테스트를 그대로 쓴다.
// 값은 이름 -> { kind, value } 의 Map 으로 받는다(재생 기록의 값 저장소와 같은 모양).

import { getComponent, makeReader, makeEnv } from '../viz/registry.js'
import { buildScene } from '../viz/layout.js'
import { createTransition, BASE_MS } from '../viz/core/transition.js'
import { drawScene } from '../viz/core/draw.js'
import { hitNode } from '../viz/core/hit.js'
import { bgA, line2 } from '../theme.js'
import { createCanvasSurface } from './surface.js'

/* 값 하나의 kind. registry.js 의 판정과 같다 */
export function kindOf(v) {
  if (Array.isArray(v)) {
    if (v.length && v.every((x) => Array.isArray(x) && x.length && x.every((y) => Array.isArray(y)))) return 'cube'
    if (v.length && v.every((x) => Array.isArray(x))) return 'table'
    if (v.length && v.every((x) => x && typeof x === 'object' && !Array.isArray(x))) return 'records'
    return 'list'
  }
  if (v && typeof v === 'object') return 'record'
  return 'scalar'
}

/* 이름별 값 객체를 값 저장소 Map 으로 */
export function valuesOf(state) {
  return new Map(Object.entries(state || {}).map(([name, value]) => [name, { kind: kindOf(value), value }]))
}

/*
 * 구성 줄 [{ kit, ref, opts }] 과 값 저장소로 장면 노드를 만든다.
 * 반환: { nodes, errors }. 바인딩이 실패한 줄은 그리지 않고 errors 에 '<줄>: <코드> <설명>' 을 남긴다.
 */
export function kitScene(lines, values, W, H) {
  const read = makeReader(values)
  const errors = []
  const entries = lines.map((line, i) => {
    const comp = getComponent(line.kit)
    if (!comp) { errors.push(`${i}: unknown ${line.kit}`); return { comp: { area: 'main', weight: 1, build: () => [] }, props: null } }
    const r = comp.fromValues(line.ref, line.opts || {}, read)
    if (r.error) errors.push(`${i}: ${r.error.code} ${r.error.detail}`)
    return { comp, props: r.error ? null : r, area: line.opts && line.opts.area }
  })
  return { nodes: buildScene(entries, W, H, makeEnv), errors }
}

/* 면의 바탕: 뒤 층이 비치지 않을 만큼 불투명한 판과 외곽선 */
function backdrop(ctx, W, H) {
  ctx.fillStyle = bgA(0.94)
  ctx.fillRect(0, 0, W, H)
  ctx.strokeStyle = line2()
  ctx.lineWidth = 1
  ctx.strokeRect(0.5, 0.5, W - 1, H - 1)
}

/*
 * 키트 구성 줄을 그리는 면.
 * opts: { width, height, pixelRatio, lines }
 * set(values, { head, playing, speed, reduced }): 값을 바꾼다. 장면이 바뀌었으면 true.
 * tick(now): 전환 중이면 다시 그리고 true 를 돌려준다(무대가 계속 그려야 한다는 뜻).
 * hit(x, y): 그 자리의 노드(src 가 있는 것) 또는 null.
 */
export function createKitSurface({ width, height, pixelRatio = 2, lines }) {
  const tr = createTransition()
  let nodes = [], shown = [], errors = []
  let sig = null, changedAt = -Infinity
  let play = { head: 0, playing: false, speed: 1, reduced: false }

  const surface = createCanvasSurface({
    width, height, pixelRatio,
    paint(ctx, W, H, now) {
      backdrop(ctx, W, H)
      shown = tr.frame({ id: surface, head: play.head, scene: nodes, now, playing: play.playing, speed: play.speed, reduced: play.reduced })
      drawScene(ctx, shown)
    },
  })

  function set(values, p = {}) {
    const built = kitScene(lines, values, width, height)
    const next = JSON.stringify(built.nodes)
    errors = built.errors
    play = { head: p.head ?? 0, playing: !!p.playing, speed: p.speed || 1, reduced: !!p.reduced }
    if (next === sig) return false
    sig = next
    nodes = built.nodes
    changedAt = performance.now()
    surface.repaint(changedAt)
    return true
  }

  function tick(now) {
    if (now - changedAt > BASE_MS + 50) return false
    surface.repaint(now)
    return true
  }

  return {
    ...surface,
    set, tick,
    hit(x, y) { return hitNode(shown.length ? shown : nodes, x, y) },
    errors() { return errors },
  }
}

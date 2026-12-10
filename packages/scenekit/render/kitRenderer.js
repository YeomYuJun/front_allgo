// 키트 렌더러(2차원 캔버스). frameLab 의 renderer 계약 { draw(ctx, view), stat(view) } 에 hit(x, y), sceneAt(k) 를 더한다.
// 장면 노드는 model.js 의 장면 모델이 만들고 여기서는 전환과 맞춤 변환을 적용해 그린다.

import { createGenericRenderer } from './legacy/genericRenderer.js'
import { prefersReducedMotion } from './motion.js'
import { createTransition } from './transition.js'
import { drawScene } from './draw.js'
import { hitNode } from './hit.js'
import { directOn, refsOf, focusSet, applyFocus } from '../scene/direct.js'
import { createSceneModel } from './model.js'
import { createStageRenderer, supportsStage } from './stage3d/stageRenderer.js'

export { linesOf, historyOf } from './model.js'

// 렌더러 설정 값. 키트 기록을 2차원으로 그릴지 3차원으로 그릴지는 createAutoRenderer 의 mode 가 정한다
export const RENDERERS = ['legacy', 'kit']

/*
 * 렌더러 설정. 주소의 ?renderer= 가 있으면(개발 서버와 평가 하네스) 그 값, 없으면 env 값, 그것도 아니면 legacy.
 * env: VITE_AI_RENDERER 값, search: location.search, allowQuery: 주소 값을 받을지
 */
export function rendererSetting(env, search = '', allowQuery = true) {
  const q = allowQuery ? new URLSearchParams(search || '').get('renderer') : null
  if (RENDERERS.includes(q)) return q
  return RENDERERS.includes(env) ? env : 'legacy'
}

/* 기록과 설정으로 쓸 렌더러 이름. 키트 방식 기록은 설정과 무관하게 kit */
export function pickRenderer(input, setting) {
  if (input && input.record === 'kit') return 'kit'
  return setting === 'kit' ? 'kit' : 'legacy'
}

export function createKitRenderer() {
  const model = createSceneModel()
  let c = null
  let shown = []
  const tr = createTransition()

  return {
    draw(ctx, view) {
      c = model.prepare(view)
      c.W = view.W; c.H = view.H
      const head = Math.min(view.head || 0, c.replay.total)
      const scene = model.decorated(head, view.W, view.H)
      shown = tr.frame({
        id: c, head, scene, now: performance.now(),
        playing: !!view.playing, speed: view.speed || 1, reduced: prefersReducedMotion(),
      })
      c.head = head
      // 연출 설정이 켜진 키트 기록이면 이 프레임이 바꾼 이름을 읽는 줄 밖의 노드를 흐리게 그린다
      const focus = directOn() && c.record === 'kit' ? focusSet(refsOf(c.comp), c.replay.at(head).touched) : null
      const fit = model.fitFor(view.W, view.H)
      ctx.save()
      ctx.translate(fit.tx, fit.ty)
      ctx.scale(fit.s, fit.s)
      drawScene(ctx, applyFocus(shown, focus))
      ctx.restore()
    },

    stat(view) { return model.stat(view) },

    /* (x, y) 에 그려진 노드의 src 에 그 값을 마지막으로 기록한 줄(line)을 더한 것. 없으면 null */
    hit(x, y) {
      // 캔버스 좌표를 장면 좌표로 되돌린다(draw 의 맞춤 변환의 역)
      const fit = c && c.fit ? c.fit : { s: 1, tx: 0, ty: 0 }
      const n = hitNode(shown, (x - fit.tx) / fit.s, (y - fit.ty) / fit.s)
      if (!n) return null
      return { ...n.src, line: model.lineOf(n.src, c ? c.head || 0 : 0) }
    },

    sceneAt(k) { return model.sceneAt(k) },

    /* 장면 좌표 (x, y) 가 마지막으로 그린 캔버스에서 놓인 자리 [x, y] */
    toCanvas(x, y) {
      const fit = c && c.fit ? c.fit : { s: 1, tx: 0, ty: 0 }
      return [x * fit.s + fit.tx, y * fit.s + fit.ty]
    },
  }
}


/*
 * 설정과 기록에 따라 매 호출 렌더러 하나에 맡기는 렌더러.
 * setting: 'legacy' | 'kit'. 키트로 그리는 기록은 WebGL2 가 되고 mode 가 '3d' 이면 3차원 무대(stage3d/stageRenderer.js)로,
 * 아니면 2차원 캔버스로 그린다. hit, sceneAt 는 키트로 그릴 때만 값을 낸다.
 * opts: { mode: '3d' | '2d'(기본 '3d'), depth: 높이 배수, onDepth(v): 무대 위 휠로 높이 배수가 바뀌었을 때 }
 */
export function createAutoRenderer(setting, opts = {}) {
  const kit = createKitRenderer()
  const legacy = createGenericRenderer()
  const can3d = supportsStage()
  let stage = null
  let mode = opts.mode === '2d' ? '2d' : '3d'
  let depth = typeof opts.depth === 'number' ? opts.depth : 1
  let last = 'legacy'
  const showStage = (on) => { const el = stage && stage.canvas(); if (el) el.style.display = on ? '' : 'none' }
  const use = (view) => {
    const name = pickRenderer(view && view.input, setting)
    last = name === 'kit' && can3d && mode === '3d' ? 'stage' : name
    if (last === 'stage' && !stage) stage = createStageRenderer({ depth, onDepth: (v) => { depth = v; if (typeof opts.onDepth === 'function') opts.onDepth(v) } })
    showStage(last === 'stage')
    return last === 'stage' ? stage : last === 'kit' ? kit : legacy
  }
  const active = () => (last === 'stage' ? stage : last === 'kit' ? kit : null)
  return {
    draw(ctx, view) { use(view).draw(ctx, view) },
    stat(view) { return use(view).stat(view) },
    hit(x, y) { const r = active(); return r ? r.hit(x, y) : null },
    sceneAt(k) { const r = active(); return r ? r.sceneAt(k) : null },
    toCanvas(x, y) { const r = active(); return r ? r.toCanvas(x, y) : [x, y] },
    /* 지금 그리는 렌더러 이름: 'legacy' | 'kit' | 'stage' */
    current() { return last },
    can3d() { return can3d },
    mode() { return mode },
    setMode(m) { mode = m === '2d' ? '2d' : '3d' },
    depth() { return depth },
    /* 높이 배수(0..2). 0 이면 3차원 무대에서도 평면으로 보인다 */
    setDepth(v) { depth = Math.max(0, Math.min(2, Number(v) || 0)); if (stage) stage.setDepth(depth) },
    resetView() { if (stage) stage.resetView() },
    /* 확인용: 3차원 무대의 카메라와 판 상태. 무대를 쓰지 않으면 null */
    info(o) { return stage ? stage.info(o) : null },
    dispose() { if (stage) stage.dispose(); stage = null },
  }
}

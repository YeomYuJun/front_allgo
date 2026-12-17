// 실행 기록을 되풀이해 보는 알고리즘 페이지의 공통 부분: 요청, 재생, 점 무대에 그리기
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { useLabHotkeys } from './useLabHotkeys.js'
import { useLabRequest } from './useLabRequest.js'
import { useLabStage } from './useLabStage.js'
import { useTraceRunner } from './useTraceRunner.js'
import { POINTS, stage } from '../stage/stage.js'

// 무대가 작을수록 점이 겹쳐 밝아진다. 1440 x 900 화면의 무대(높이 540)와 비슷한 밝기로 맞춘다
function evenGain(wide = 1.7) {
  const [w, h] = stage.size(), tall = h * Math.min(window.devicePixelRatio || 1, 1.75), side = tall * Math.min(1, w / h / wide)
  return Math.max(0.4, Math.min(1.4, side / 540 / Math.max(1, tall / 900) * Math.sqrt(84000 / POINTS)))
}

/**
 * @param {import('vue').Ref} stageRef  StageSlot 의 ref
 * @param {object} o
 * @param {string} o.key  강조색을 고르는 이름
 * @param {Function} o.createLab  lib/*Lab.js. version 이 바뀌면 그림을 다시 만들고, layout 도 바뀌었으면 점이 옮겨 간다
 * @param {Function} o.send  서비스 함수
 * @param {number} [o.live]  실행한 뒤에 값을 고치면 이만큼(ms) 기다렸다가 다시 계산한다. 없으면 실행을 눌러야 한다
 * @param {boolean} [o.replay]  다시 계산한 결과를 처음부터 재생한다. 아니면 보던 자리를 지킨다
 * @param {(ctx:CanvasRenderingContext2D, w:number, h:number, marks:any) => void} [o.paint]  정면 그림. 있으면 아래의 build, frame, ink 는 쓰지 않는다
 * @param {(lab:object) => Float32Array} o.build  점 배열
 * @param {(dt:number, calm:boolean, lab:object) => number} o.frame  매 프레임. 켜짐 값을 돌려준다
 * @param {(lab:object) => any} o.marks  겹친 표시가 쓰는 값
 * @param {(ctx:CanvasRenderingContext2D, pr:Function, marks:any) => void} o.ink
 * @param {object} o.stage  useLabStage 에 그대로 넘길 나머지(mode, view, wide, 포인터와 키보드)
 */
export function useTraceLab(stageRef, o) {
  const speed = ref(o.speed), stat = ref({}), ran = ref(false)
  let drawn = -1, layout = null, opening = 0, gone = false, timer = null, token = 0, lit = 0, marks = null, entered = false, flatKey = null

  const { slow, failed, ask } = useLabRequest(o.send)
  const runner = useTraceRunner({
    getLab: () => (gone ? null : lab),
    solve: async () => { cancelSoon(); const t = await ask(lab.getState); ran.value = true; return t },
  })
  const lab = o.createLab({
    onStat: (s) => { stat.value = s },
    onEdit: () => { if (o.live && ran.value) solveSoon(); else runner.markDirty() },
  })
  lab.setSpeed(o.speed)

  /* ---- 그림 ---- */
  const surface = useLabStage(stageRef, {
    ...o.stage,
    lab: o.key,
    paint: o.paint && ((c, w, h) => o.paint(c, w, h, marks)),
    view() { const v = [...o.stage.view()]; v[5] *= evenGain(o.stage.wide); return v },
    tick(dt, calm) {
      // 새 그림의 응답을 기다리는 동안에는 앞 그림을 그대로 둔다
      if (opening) return lit
      if (lab.version !== drawn) draw(lab.layout !== layout)
      // 점이 자리를 잡은 뒤에 재생한다
      if (stage.state.m >= 1 && stage.state.docked) lab.tick(dt, calm)
      marks = o.marks(lab)
      if (o.paint) return null
      lit = o.frame(dt, calm, lab)
      return lit
    },
    // 새 그림의 응답을 기다리는 동안에는 정면 그림도 그대로 둔다
    inkKey: () => (opening && o.paint ? flatKey : (flatKey = [drawn, marks, o.stage.inkKey?.()])),
    ink: (c, pr) => { if (marks) o.ink(c, pr, marks) },
    restore: () => draw(false),
  })

  function draw(morph) {
    drawn = lab.version
    layout = lab.layout
    if (o.paint) {
      marks = o.marks(lab)
      if (!entered) surface.enter()
      entered = true
      return
    }
    surface.redraw(o.build(lab), morph)
  }

  /* ---- 실행 ---- */
  function solveSoon() {
    clearTimeout(timer)
    const id = ++token
    timer = setTimeout(async () => {
      if (o.replay) { runner.run(); return }
      try {
        const t = await ask(lab.getState)
        if (gone || id !== token) return
        lab.setTrace(t, true)
        runner.markClean()
      } catch (e) {
        console.error('live solve failed:', e)
      }
    }, o.live)
  }
  function cancelSoon() { clearTimeout(timer); token++ }

  // 그림을 통째로 바꾸고 실행한다. 응답이 온 뒤에 앞 그림에서 한 번에 옮겨 간다
  async function open(change) {
    opening++
    change?.()
    cancelSoon()
    await runner.run()
    if (--opening || gone) return
    draw(true)
  }

  onMounted(() => open())
  onBeforeUnmount(() => { gone = true; cancelSoon() })
  useLabHotkeys({
    onPlayPause: () => (lab.isPlaying() ? runner.pause() : runner.play()),
    onReset: runner.reset,
    onStepForward: runner.step,
  })

  return {
    lab, runner, stat, speed, slow, failed, ran, open, patch: surface.patch,
    get opening() { return opening > 0 },
    setSpeed(v) { speed.value = v; lab.setSpeed(v) },
    toTop: () => window.scrollTo({ top: 0, behavior: surface.calm ? 'auto' : 'smooth' }),
  }
}

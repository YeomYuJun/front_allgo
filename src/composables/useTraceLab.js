// 실행 기록을 되풀이해 보는 알고리즘 페이지의 공통 부분: 요청, 재생, 정면 그림
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { useLabHotkeys } from './useLabHotkeys.js'
import { useLabRequest } from './useLabRequest.js'
import { useLabStage } from './useLabStage.js'
import { useTraceRunner } from './useTraceRunner.js'
import { stage } from '../stage/stage.js'

/**
 * @param {import('vue').Ref} stageRef  StageSlot 의 ref
 * @param {object} o
 * @param {string} o.key  강조색을 고르는 이름
 * @param {number} o.speed  처음 속도
 * @param {Function} o.createLab  lib/*Lab.js. 그림이 달라지면 version 이 바뀐다
 * @param {Function} o.send  서비스 함수
 * @param {number} [o.live]  실행한 뒤에 값을 고치면 이만큼(ms) 기다렸다가 다시 계산한다. 없으면 실행을 눌러야 한다
 * @param {boolean} [o.replay]  다시 계산한 결과를 처음부터 재생한다. 아니면 보던 자리를 지킨다
 * @param {(dt:number, calm:boolean, lab:object) => void} [o.frame]  매 프레임. 움직이는 값을 나아가게 한다
 * @param {(lab:object) => any} o.marks  그림이 쓰는 값. 바뀌면 다시 그린다
 * @param {(ctx:CanvasRenderingContext2D, w:number, h:number, marks:any) => void} o.paint
 * @param {object} [o.stage]  useLabStage 에 그대로 넘길 나머지(inkKey, 포인터와 키보드)
 */
export function useTraceLab(stageRef, o) {
  const speed = ref(o.speed), stat = ref({}), ran = ref(false)
  let drawn = -1, opening = 0, gone = false, timer = null, token = 0, marks = null, entered = false, held = null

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
    paint: (c, w, h) => o.paint(c, w, h, marks),
    tick(dt, calm) {
      if (opening) return
      // 점이 자리를 잡은 뒤에 재생한다
      if (stage.state.m >= 1 && stage.state.docked) lab.tick(dt, calm)
      o.frame?.(dt, calm, lab)
      look()
    },
    // 새 그림의 응답을 기다리는 동안에는 앞 그림을 그대로 둔다
    inkKey: () => (opening ? held : (held = [drawn, marks, o.stage?.inkKey?.()])),
  })
  function look() { drawn = lab.version; marks = o.marks(lab) }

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

  // 그림을 통째로 바꾸고 실행한다. 응답이 온 뒤에 한 번에 바뀐다
  async function open(change) {
    opening++
    change?.()
    cancelSoon()
    await runner.run()
    if (--opening || gone) return
    o.frame?.(0, true, lab)
    look()
    if (!entered) surface.enter()
    entered = true
  }

  onMounted(() => open())
  onBeforeUnmount(() => { gone = true; cancelSoon() })
  useLabHotkeys({
    onPlayPause: () => (lab.isPlaying() ? runner.pause() : runner.play()),
    onReset: runner.reset,
    onStepForward: runner.step,
  })

  return {
    lab, runner, stat, speed, slow, failed, ran, open,
    get opening() { return opening > 0 },
    setSpeed(v) { speed.value = v; lab.setSpeed(v) },
    toTop: () => window.scrollTo({ top: 0, behavior: surface.calm ? 'auto' : 'smooth' }),
  }
}

// BFS 와 DFS 페이지가 함께 쓰는 것: 미로를 고치는 조작과 칸 표시
import { ref } from 'vue'
import { useTraceLab } from './useTraceLab.js'
import { fg } from '../lib/theme.js'
import { fitCells } from '../stage/flat/cells.js'

const MOVES = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }

/**
 * @param {import('vue').Ref} stageRef  StageSlot 의 ref
 * @param {object} o  useTraceLab 의 key, speed, createLab, send, marks 와 아래 값
 * @param {Function} o.paint  (ctx, 칸의 자리, lab, marks)
 */
export function useMazeLab(stageRef, o) {
  const tool = ref('wall'), size = ref(24)
  let at = null, hover = -1, cursor = -1, last = null
  const focused = () => document.activeElement === stageRef.value?.surface
  const pick = (x, y) => at?.at(x, y) ?? -1
  const leave = () => { hover = cursor = -1; last = null }

  const page = useTraceLab(stageRef, {
    ...o,
    live: 130,
    paint(c, w, h, marks) {
      const { cols, rows } = page.lab.maze
      at = fitCells(cols, rows, w, h, window.devicePixelRatio || 1)
      o.paint(c, at, page.lab, marks)
      if (hover >= 0) at.outline(c, hover, fg(), 2)
      if (cursor >= 0 && focused()) at.outline(c, cursor, fg(), 3)
    },
    stage: {
      inkKey: () => [hover, focused() ? cursor : -1],
      down(x, y) {
        if (page.opening) return
        const u = pick(x, y)
        last = [x, y]
        cursor = -1
        page.lab.beginPaint(u)
        page.lab.paint(tool.value, u)
      },
      // 빨리 끌어도 지나간 칸이 빠지지 않게 사이를 나눠 칠한다
      drag(x, y) {
        if (page.opening || !last) return
        const n = Math.max(1, Math.ceil(Math.hypot(x - last[0], y - last[1]) / 8))
        for (let i = 1; i <= n; i++) page.lab.paint(tool.value, pick(last[0] + (x - last[0]) * i / n, last[1] + (y - last[1]) * i / n))
        last = [x, y]
      },
      hover(x, y) { hover = x === null || page.opening ? -1 : pick(x, y) },
      key(e) {
        const { cols, rows, start } = page.lab.maze, move = MOVES[e.key]
        if (!move && e.code !== 'Space') return false
        // 같은 키를 쓰는 페이지 단축키(재생, 다음 단계)가 함께 눌리지 않게 한다
        e.stopPropagation()
        if (page.opening) return true
        hover = -1
        if (cursor < 0) cursor = start
        if (move) {
          const r = Math.floor(cursor / cols) + move[0], c = cursor % cols + move[1]
          if (r >= 0 && r < rows && c >= 0 && c < cols) cursor = r * cols + c
        } else if (!e.repeat) { page.lab.beginPaint(cursor); page.lab.paint(tool.value, cursor) }
        return true
      },
    },
  })

  return {
    ...page, tool, size,
    open(change) { leave(); return page.open(change) },
    setSize(v) { size.value = v; leave(); page.lab.setSize(v) },
  }
}

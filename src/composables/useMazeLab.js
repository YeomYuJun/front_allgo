// BFS 와 DFS 페이지가 함께 쓰는 것: 미로를 고치는 조작과 칸 표시
import { ref } from 'vue'
import { useTraceLab } from './useTraceLab.js'
import { INK } from '../stage/points.js'
import { POINTS } from '../stage/stage.js'
import { mazeGrid } from '../stage/plots/maze.js'
import { fitCells } from '../stage/flat/cells.js'

const MOVES = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }

/**
 * @param {import('vue').Ref} stageRef  StageSlot 의 ref
 * @param {object} o  useTraceLab 의 key, createLab, send, marks 와 아래 값
 * @param {number} [o.speed]  처음 속도
 * @param {Function} [o.paint]  정면 그림. (ctx, 칸의 자리, lab, marks). 있으면 아래 값은 쓰지 않는다
 * @param {number} o.mode  stage/shaders.js 의 MODE
 * @param {number[]} o.view  시점
 * @param {Function} o.createPlot  stage/plots/*.js
 * @param {(dt:number, lab:object, plot:object) => number} o.progress  켜짐 값
 */
export function useMazeLab(stageRef, o) {
  const tool = ref('wall'), size = ref(24)
  const plot = o.paint ? null : o.createPlot(POINTS)
  let at = null, grid = null, hover = -1, cursor = -1, last = null
  const focused = () => document.activeElement === stageRef.value?.surface
  const pick = (x, y, pr) => (o.paint ? at?.at(x, y) ?? -1 : grid ? grid.pick(x, y, pr, page.lab.maze.walls) : -1)
  const leave = () => { hover = cursor = -1; last = null }

  const page = useTraceLab(stageRef, {
    ...o,
    speed: o.speed ?? 8,
    live: 130,
    paint: o.paint && ((c, w, h, marks) => {
      const { cols, rows } = page.lab.maze
      at = fitCells(cols, rows, w, h, window.devicePixelRatio || 1)
      o.paint(c, at, page.lab, marks)
      if (hover >= 0) at.outline(c, hover, INK.fg, 2)
      if (cursor >= 0 && focused()) at.outline(c, cursor, INK.fg, 3)
    }),
    build({ maze, trace }) {
      grid = mazeGrid(maze.cols, maze.rows)
      plot.setMaze(maze)
      plot.setTrace(trace)
      return plot.build()
    },
    // 움직임 줄이기에서는 빛이 가라앉은 결과를 바로 보인다
    frame: (dt, calm, lab) => o.progress(calm ? 1 : dt, lab, plot),
    ink(c, pr, marks) {
      const { walls } = page.lab.maze, at = (u, w) => grid.outline(c, pr, u, walls[u] ? grid.high : 0, INK.fg, w)
      plot.ink(c, pr, marks)
      if (hover >= 0) at(hover, 1.5)
      if (cursor >= 0 && focused()) at(cursor, 2.5)
    },
    stage: {
      mode: o.mode,
      view: () => o.view,
      inkKey: () => [hover, focused() ? cursor : -1],
      down(x, y, pr) {
        if (page.opening) return
        const u = pick(x, y, pr)
        last = [x, y]
        cursor = -1
        page.lab.beginPaint(u)
        page.lab.paint(tool.value, u)
      },
      // 빨리 끌어도 지나간 칸이 빠지지 않게 사이를 나눠 칠한다
      drag(x, y, pr) {
        if (page.opening || !last) return
        const n = Math.max(1, Math.ceil(Math.hypot(x - last[0], y - last[1]) / 8))
        for (let i = 1; i <= n; i++) page.lab.paint(tool.value, pick(last[0] + (x - last[0]) * i / n, last[1] + (y - last[1]) * i / n, pr))
        last = [x, y]
      },
      hover(x, y, pr) { hover = x === null || page.opening ? -1 : pick(x, y, pr) },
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

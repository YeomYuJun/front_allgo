// DFS 응답을 정면 격자의 색으로 바꾼다. 지금 들어가 있는 길은 깊을수록 밝고 선으로 이으며, 되돌아 나온 칸은 붉은 쪽으로 어둡다.
import { colorsOf } from '../../lib/palette.js'
import { cell, stColor } from '../../lib/theme.js'
import { mix, seenTone } from './cells.js'
import { paintMaze } from './maze.js'

/* head 는 지나간 단계 수, deepest 는 가장 깊은 깊이 */
export function paintDfs(c, at, maze, { events, deepest, found }, { head, phase }) {
  const { acc } = colorsOf('dfs'), left = mix(cell(), stColor('reject'), 0.26), marks = new Map(), stack = []
  for (let i = 0; i < head; i++) {
    if (events[i].type === 'push') stack.push(events[i].cell)
    else marks.set(stack.pop(), { color: left })
  }
  stack.forEach((u, d) => marks.set(u, { color: seenTone(acc, d / deepest) }))
  paintMaze(c, at, {
    maze, acc, marks, path: stack, grown: stack.length - 1,
    reached: phase === 'done' && found, now: phase === 'search' ? stack.at(-1) : -1,
  })
}

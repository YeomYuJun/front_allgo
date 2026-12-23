// BFS 와 DFS 가 함께 쓰는 미로. 벽, 시작과 도착을 고치기만 하고 탐색은 백엔드가 한다.
import { idx, inBounds, randomMaze } from './bfsGrid.js'

const DENSITY = 0.28 // 새 미로에서 벽의 비율

export function createMaze(n) {
  let cols, rows, walls, start, goal, filling = true

  // 시작과 도착이 이어진 미로만 쓴다
  function joined() {
    const seen = new Set([start]), list = [start]
    for (const u of list) {
      const r = Math.floor(u / cols), c = u % cols
      for (const [a, b] of [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]]) {
        const v = idx(a, b, cols)
        if (inBounds(a, b, rows, cols) && !walls[v] && !seen.has(v)) { seen.add(v); list.push(v) }
      }
    }
    return seen.has(goal)
  }

  const maze = {
    get state() { return { rows, cols, walls, start, goal } },
    resize(width) {
      cols = width
      rows = Math.max(8, Math.round(width * 2 / 3))
      const middle = Math.floor(rows / 2)
      start = idx(middle, 2, cols)
      goal = idx(middle, cols - 3, cols)
      maze.randomize()
    },
    randomize() { for (let i = 0; i < 60; i++) { walls = randomMaze(rows, cols, DENSITY, start, goal); if (joined()) return } },
    /* 줄마다 벽을 16진수로 적은 미로를 연다. 한 자리가 칸 네 개다 */
    load(text) {
      const lines = text.split(' ')
      maze.resize(lines[0].length * 4)
      walls = lines.flatMap((line) => [...line].flatMap((h) => [8, 4, 2, 1].map((bit) => (parseInt(h, 16) & bit) > 0)))
    },
    clear() { walls = new Array(rows * cols).fill(false) },
    /* 벽 배열을 통째로 바꾼다. 길이는 rows * cols 여야 한다 */
    put(next) { walls = next },
    /* 누른 칸이 벽이면 이번에 끄는 동안 지우고, 아니면 그린다 */
    begin(u) { filling = !walls[u] },
    /* 도구를 칸 하나에 쓴다. 바뀐 것이 있으면 true */
    use(tool, u) {
      if (u < 0) return false
      if (tool === 'start' || tool === 'goal') {
        if (walls[u] || u === start || u === goal) return false
        if (tool === 'start') start = u; else goal = u
        return true
      }
      const on = tool === 'wall' && filling
      if (u === start || u === goal || walls[u] === on) return false
      walls[u] = on
      return true
    },
  }
  maze.resize(n)
  return maze
}

// 장면 안에서 입력 고치기. 장면 칸(src.name, at)을 입력 문자열의 위치로 옮기는 손으로 쓴 대응과 형식 검사.
// 형식 검사는 IR 입력 문법(agm-ir/1 의 vars, input)을 irGen.validate 로 돌린다.
import { validate } from './irGen.js'

// maze 입력: "R C" 한 줄, 그 뒤 길이 C 의 '.#' 줄 R 개
export const MAZE_IR = {
  vars: [
    { name: 'R', type: 'int', min: '1', max: '30' },
    { name: 'C', type: 'int', min: '1', max: '30' },
    { name: 'row', type: 'string', min: 'C', max: 'C', charset: '.#' },
  ],
  input: [{ line: ['R', 'C'] }, { repeat: 'R', body: [{ line: ['row'] }] }],
}

function splitLines(text) {
  return String(text == null ? '' : text).replace(/\r\n?/g, '\n').split('\n')
}

/*
 * 글자 격자 입력의 대응. 장면 name[r][c] 칸이 입력의 비지 않은 줄 중 0부터 센 (head + r)번째 줄의 c번째 글자다.
 * opts: { name, ir, rowVar, head(격자 앞 줄 수), cycle(누를 때마다 바뀌는 글자 순서), locked([[r, c]]), label }
 * 반환: { name, mapping, check(text), toggle(text, at), where(at) }
 */
export function createGridEdit({ name, ir, rowVar, head = 1, cycle = ['.', '#'], locked = [], label = '칸' }) {
  const lockedSet = new Set(locked.map(([r, c]) => `${r},${c}`))

  function check(text) {
    const v = validate(ir, text)
    if (v.ok) return { ok: true }
    const e = v.error
    return { ok: false, message: `${e.line}번째 줄: ${e.message}` }
  }

  function where([r, c]) {
    return `입력 ${head + r + 1}번째 줄(${rowVar} 의 ${r + 1}번째 반복) ${c + 1}번째 글자`
  }

  function toggle(text, at) {
    const [r, c] = at
    if (lockedSet.has(`${r},${c}`)) return { ok: false, kind: 'locked', reason: `[${r}][${c}] 칸은 바꿀 수 없습니다` }
    const v = check(text)
    if (!v.ok) return { ok: false, kind: 'bad-format', reason: `지금 입력이 형식에 맞지 않아 칸을 바꿀 수 없습니다. ${v.message}` }
    const lines = splitLines(text)
    const filled = []
    lines.forEach((l, i) => { if (l.trim() !== '') filled.push(i) })
    const li = filled[head + r]
    if (li === undefined) return { ok: false, kind: 'outside', reason: `[${r}][${c}] 칸에 해당하는 입력 줄이 없습니다` }
    const row = [...lines[li].trim()]
    if (c < 0 || c >= row.length) return { ok: false, kind: 'outside', reason: `[${r}][${c}] 칸에 해당하는 글자가 없습니다` }
    const from = row[c]
    const k = cycle.indexOf(from)
    const to = cycle[(k + 1) % cycle.length]
    row[c] = to
    lines[li] = row.join('')
    return { ok: true, text: lines.join('\n'), at: [r, c], from, to }
  }

  return {
    name, label, check, toggle, where,
    mapping: `장면 ${name}[r][c] -> 입력 ${rowVar} 의 r번째 반복, c번째 글자(${cycle.map((ch) => `'${ch}'`).join(' / ')})`,
  }
}

// maze 예시의 대응: 거리 판의 칸을 누르면 벽과 빈칸이 바뀐다. 시작 칸은 잠근다
export const MAZE_EDIT = createGridEdit({ name: 'dist', ir: MAZE_IR, rowVar: 'row', head: 1, cycle: ['.', '#'], locked: [[0, 0]], label: '벽' })

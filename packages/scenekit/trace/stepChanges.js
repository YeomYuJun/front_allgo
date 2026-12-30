// 프레임 하나가 바꾼 값의 목록. rec 프레임의 args.set 과 직전 값 저장소(replay.at(k - 1).values)를 대조한다.
// 재생 화면이 단계마다 "어느 칸이 무엇에서 무엇으로 바뀌었는지"를 문장으로 보이는 데 쓴다. rec 가 아닌 프레임은 빈 목록이다.

// 전체 값으로 기록된 배열에서 바뀐 칸을 찾을 때 보는 칸 수의 상한
const SCAN_MAX = 20000

function opsOf(frame) {
  if (!frame || !frame.args) return []
  return frame.op === 'group' && Array.isArray(frame.args.ops) ? frame.args.ops : [frame]
}

function isPatch(v) { return !!v && typeof v === 'object' && !Array.isArray(v) && Array.isArray(v.p) }
function isPlain(v) { return v === null || ['number', 'string', 'boolean'].includes(typeof v) }

function dig(value, path) {
  let cur = value
  for (const i of path) {
    if (!Array.isArray(cur)) return undefined
    cur = cur[i]
  }
  return cur
}

/* 같은 모양의 중첩 배열 두 개에서 값이 다른 칸의 경로를 out 에 넣는다. 모양이 다르면 false */
function diff(a, b, path, out, budget) {
  if (Array.isArray(a) !== Array.isArray(b)) return false
  if (!Array.isArray(b)) {
    if (!isPlain(a) || !isPlain(b)) return false
    if (!Object.is(a, b)) out.push({ at: path, from: a, to: b })
    return true
  }
  if (a.length !== b.length) return false
  for (let i = 0; i < b.length; i++) {
    if (--budget.left < 0) return false
    if (!diff(a[i], b[i], [...path, i], out, budget)) return false
  }
  return true
}

/*
 * frame: 봉투의 프레임 하나. prev: 그 프레임을 적용하기 전의 값 저장소(Map: 이름 -> { kind, value }).
 * 반환: 칸이나 값 하나는 { name, at(색인 경로 또는 null), from(없으면 undefined), to },
 *       직전 값과 모양이 달라 배열 전체를 새로 기록한 것은 { name, at: null, whole: true, size(바깥 길이) }
 */
export function stepChanges(frame, prev) {
  const out = []
  for (const o of opsOf(frame)) {
    if (o.op !== 'rec' || !o.args.set || typeof o.args.set !== 'object') continue
    for (const [name, v] of Object.entries(o.args.set)) {
      const before = prev && prev.get(name) ? prev.get(name).value : undefined
      if (isPatch(v)) {
        for (const e of v.p) {
          if (!Array.isArray(e) || e.length < 2) continue
          const at = e.slice(0, -1)
          out.push({ name, at, from: dig(before, at), to: e[e.length - 1] })
        }
      } else if (isPlain(v)) {
        out.push({ name, at: null, from: isPlain(before) ? before : undefined, to: v })
      } else if (Array.isArray(v)) {
        const cells = []
        if (Array.isArray(before) && diff(before, v, [], cells, { left: SCAN_MAX })) for (const c of cells) out.push({ name, ...c })
        else out.push({ name, at: null, whole: true, size: v.length })
      }
    }
  }
  return out
}

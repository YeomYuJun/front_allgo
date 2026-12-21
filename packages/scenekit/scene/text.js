// 구성 요소가 쓰는 글자 도구: 값 표기, 제목 줄 높이, 빈 안내 글. DOM 과 색을 모른다.

export const TITLE_H = 22
export const EMPTY_TEXT = '아직 값이 없습니다'
// 기록된 값이 빈 구조(길이 0 인 큐, 스택, 배열 등)일 때의 글
export const VOID_TEXT = '비어 있음'
export const INF = String.fromCharCode(0x221e)

/* 값 표기. null 은 빈 칸 */
export function fmt(v) {
  if (v === null || v === undefined) return ''
  if (typeof v === 'number') {
    if (v === Infinity) return INF
    if (v === -Infinity) return `-${INF}`
    if (Number.isInteger(v)) return String(v)
    return String(Math.round(v * 1000) / 1000)
  }
  if (Array.isArray(v)) return `[${v.map(fmt).join(',')}]`
  return String(v)
}

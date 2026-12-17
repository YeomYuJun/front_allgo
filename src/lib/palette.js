// 강조색을 한곳에서 정한다. CSS 변수, 점 무대의 셰이더, 무대 위에 겹친 표시가 모두 여기서 읽는다.

// 사이트 전체의 강조색 이름
export const PALETTE = 'lime'

// 실험마다 다르게 할 때만 적는다. 예: { bfs: 'cyan', sorting: 'amber' }
export const BY = {}

// acc 는 그림과 실행 버튼, hover 와 deep 은 버튼의 상태, hot 은 그림에서 가장 밝은 점
export const PALETTES = {
  lime: { acc: '#b6e33a', hover: '#c4ec55', deep: '#93bd22', hot: '#f7ffd6' },
  cyan: { acc: '#54d0ff', hover: '#7bdcff', deep: '#2fa8d8', hot: '#e4f7ff' },
  amber: { acc: '#ffc857', hover: '#ffd67d', deep: '#d9a437', hot: '#fff5dc' },
}

// 개발 서버에서는 주소의 ?palette=cyan 으로 다른 색을 확인할 수 있다
function siteName() {
  if (import.meta.env?.DEV && typeof location !== 'undefined') {
    const q = new URLSearchParams(location.search).get('palette')
    if (q && PALETTES[q]) return q
  }
  return PALETTE
}
const SITE = siteName()

/* 실험 key 의 강조색 묶음. key 가 없거나 따로 정하지 않았으면 사이트 색 */
export function colorsOf(key) { return PALETTES[BY[key]] || PALETTES[SITE] }

/* '#rrggbb' 를 셰이더에 넣을 0..1 값 세 개로 */
export function rgb01(hex) { return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) }

/* 실험 key 의 색을 문서의 CSS 변수에 넣는다. 값이 바뀌었으면 true */
export function applyPalette(key) {
  const css = document.documentElement.style, p = colorsOf(key)
  if (css.getPropertyValue('--acc') === p.acc) return false
  css.setProperty('--acc', p.acc)
  css.setProperty('--acc-hover', p.hover)
  css.setProperty('--acc-deep', p.deep)
  return true
}

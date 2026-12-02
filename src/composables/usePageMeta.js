// SPA 내부 이동 시 title/description/canonical/og를 갱신한다.
import { LABS } from '../content/labs.js'
import { AI_LAB_MODE } from '../lib/landingAlgorithms.js'

const SITE = 'https://allgomath.com'

// AI Problem Lab 은 LABS(프리렌더, SEO 검증, OG 이미지 대상)에 넣지 않는다.
// 라우트가 켜진 빌드에서만 메타를 두고, 검색 노출은 막는다. hidden 모드는 링크도 따라가지 않게 한다.
const AI_PAGE = AI_LAB_MODE
  ? {
      '/ai-problem-lab': {
        title: AI_LAB_MODE === 'hidden' ? 'AI Problem Lab | AllgoMath' : 'AI Problem Lab - 문제 풀이 검증과 재생 | AllgoMath',
        description: '붙여 넣은 문제로 풀이 코드를 만들고, 브라우저에서 완전탐색 결과와 대조해 검증한 뒤 실행 과정을 단계별로 재생합니다.',
        robots: AI_LAB_MODE === 'hidden' ? 'noindex,nofollow' : 'noindex',
      },
    }
  : {}

function setMeta(selector, attr, value) {
  let el = document.head.querySelector(selector)
  if (!el) {
    el = document.createElement(selector.startsWith('link') ? 'link' : 'meta')
    const m = selector.match(/\[(.+?)="(.+?)"\]/)
    if (m) el.setAttribute(m[1], m[2])
    document.head.appendChild(el)
  }
  el.setAttribute(attr, value)
}

// robots 값을 단 페이지에서 나가면 그 메타를 지운다
function setRobots(value) {
  const el = document.head.querySelector('meta[name="robots"]')
  if (value) setMeta('meta[name="robots"]', 'content', value)
  else if (el && (el.getAttribute('content') || '').startsWith('noindex')) el.remove()
}

export function applyPageMeta(route) {
  const ai = AI_PAGE[route]
  const c = LABS[route] || ai
  setRobots(ai ? ai.robots : null)
  if (!c) return
  const url = `${SITE}${route}`
  document.title = c.title
  setMeta('meta[name="description"]', 'content', c.description)
  setMeta('link[rel="canonical"]', 'href', url)
  setMeta('meta[property="og:title"]', 'content', c.title)
  setMeta('meta[property="og:description"]', 'content', c.description)
  setMeta('meta[property="og:url"]', 'content', url)
  if (c.key) setMeta('meta[property="og:image"]', 'content', `${SITE}/og/${c.key}.png`)
}

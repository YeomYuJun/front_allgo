// SPA 내부 이동 시 title/description/canonical/og를 갱신한다.
import { LABS } from '../content/labs.js'

const SITE = 'https://allgomath.com'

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

export function applyPageMeta(route) {
  const c = LABS[route]
  if (!c) return
  const url = `${SITE}${route}`
  document.title = c.title
  setMeta('meta[name="description"]', 'content', c.description)
  setMeta('link[rel="canonical"]', 'href', url)
  setMeta('meta[property="og:title"]', 'content', c.title)
  setMeta('meta[property="og:description"]', 'content', c.description)
  setMeta('meta[property="og:url"]', 'content', url)
  setMeta('meta[property="og:image"]', 'content', `${SITE}/og/${c.key}.png`)
}

// head 치환과 정적 SEO 블록 생성. prerender와 verify-seo가 공유한다.
export const SITE = 'https://allgomath.com'

export function routeToKey(route) {
  return route === '/' ? 'index.html' : route.replace(/^\//, '')
}

function jsonLd(route, c) {
  const url = `${SITE}${route}`
  if (route === '/') {
    return [
      { '@context': 'https://schema.org', '@type': 'WebSite', name: 'AllGoMath', url: SITE, description: c.description },
      {
        '@context': 'https://schema.org', '@type': 'Organization', name: 'AllGoMath', url: SITE,
        sameAs: ['https://github.com/YeomYuJun/allgomath', 'https://github.com/YeomYuJun/front_allgo'],
      },
    ]
  }
  return [
    {
      '@context': 'https://schema.org', '@type': 'LearningResource',
      name: c.nameKo, alternateName: c.nameEn, url, description: c.description,
      learningResourceType: 'interactive visualization',
      inLanguage: 'ko', isPartOf: { '@type': 'WebSite', name: 'AllGoMath', url: SITE },
    },
    {
      '@context': 'https://schema.org', '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'AllGoMath', item: SITE },
        { '@type': 'ListItem', position: 2, name: c.nameKo, item: url },
      ],
    },
  ]
}

const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]))

// ld+json 안에서는 HTML 이스케이프를 쓸 수 없으므로 여는 꺾쇠만 유니코드로 escape 한다.
const escLd = (o) => JSON.stringify(o).replace(/</g, '\\u003c')

export function buildHead(route, c) {
  const url = `${SITE}${route}`
  const og = `${SITE}/og/${c.key}.png`
  const ld = jsonLd(route, c).map((o) => `<script type="application/ld+json">${escLd(o)}</script>`).join('')
  return `<title>${esc(c.title)}</title>
<meta name="description" content="${esc(c.description)}" />
<meta name="keywords" content="${esc(c.keywords.join(', '))}" />
<link rel="canonical" href="${url}" />
<meta property="og:type" content="website" />
<meta property="og:site_name" content="AllGoMath" />
<meta property="og:title" content="${esc(c.title)}" />
<meta property="og:description" content="${esc(c.description)}" />
<meta property="og:url" content="${url}" />
<meta property="og:image" content="${og}" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:image" content="${og}" />
${ld}`
}

// 랜딩은 subtitle/explain/complexity/formula 가 비어 있어 랩 목록으로 본문을 채운다.
function landingBody(c, LABS) {
  const items = Object.entries(LABS)
    .filter(([r]) => r !== '/')
    .map(([r, o]) => `<li><a href="${r}">${esc(o.nameKo)}</a> <b>${esc(o.nameEn)}</b><p>${esc(o.description)}</p></li>`)
    .join('')

  return `<div id="prerender-seo">
<header><a href="/">AllGoMath</a></header>
<h1>${esc(c.nameEn)}<span> ${esc(c.nameKo)}</span></h1>
<p>${esc(c.description)}</p>
<nav><h2>실험실 목록</h2><ul>${items}</ul></nav>
</div>`
}

/** Vue mount()가 컨테이너를 비우므로 하이드레이션 후 사라진다. JS 로드 전까지는 폴백 화면이 된다. */
export function buildBody(route, c, LABS, cards = []) {
  if (route === '/') return landingBody(c, LABS)

  // 고지 페이지는 완성된 HTML 을 그대로 싣는다. 링크 고립을 막기 위해 랩 목록을 덧붙인다.
  if (c.bodyHtml) {
    const labNav = Object.entries(LABS)
      .filter(([r]) => r !== '/')
      .map(([r, o]) => `<a href="${r}">${esc(o.nameKo)}</a>`)
      .join(' ')
    return `<div id="prerender-seo">
<header><a href="/">AllGoMath</a></header>
<h1>${esc(c.nameKo)}<span> ${esc(c.nameEn)}</span></h1>
<p>${esc(c.subtitle)}</p>
${c.bodyHtml}
<nav><h2>실험실 목록</h2>${labNav}</nav>
</div>`
  }

  const nav = Object.entries(LABS)
    .filter(([r]) => r !== route && r !== '/')
    .map(([r, o]) => `<a href="${r}">${esc(o.nameKo)}</a>`)
    .join(' ')

  const cardHtml = cards.length
    ? `<section><h2>응용</h2>${cards.map((k) => `<article><h3>${esc(k.title)}</h3><p>${esc(k.body)}</p></article>`).join('')}</section>`
    : ''

  const meta = [c.complexity && `<p>시간복잡도 ${esc(c.complexity)}</p>`, c.formula && `<p>${esc(c.formula)}</p>`]
    .filter(Boolean).join('')

  return `<div id="prerender-seo">
<header><a href="/">AllGoMath</a></header>
<h1>${esc(c.nameKo)}<span> ${esc(c.nameEn)}</span></h1>
<p>${esc(c.subtitle)}</p>
<section><p>${esc(c.description)}</p><p>${esc(c.explain)}</p>${meta}</section>
${cardHtml}
<nav><h2>다른 실험실</h2>${nav}</nav>
</div>`
}

export const FALLBACK_CSS = `<style>#prerender-seo{max-width:760px;margin:0 auto;padding:64px 24px;font:15px/1.75 system-ui,'Malgun Gothic',sans-serif;color:#c8ccd0;background:#0a0b0c}#prerender-seo h1{font-size:30px;color:#e9ecef;margin:0 0 8px}#prerender-seo h1 span{font-size:15px;color:#7d858c;font-weight:400}#prerender-seo h2{font-size:15px;color:#a3e635;margin:32px 0 8px}#prerender-seo h3{font-size:14px;color:#e9ecef;margin:16px 0 4px}#prerender-seo a{color:#a3e635;margin-right:14px;text-decoration:none}#prerender-seo nav a{display:inline-block;margin:0 14px 8px 0}#prerender-seo ul{list-style:none;padding:0}#prerender-seo li{margin:0 0 18px}#prerender-seo li b{font-size:13px;color:#7d858c;font-weight:400}#prerender-seo li p{margin:2px 0 0}</style>`

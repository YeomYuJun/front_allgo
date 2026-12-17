// 랩별 1200x630 OG 이미지. 폰트를 명시 주입해 CI와 로컬 출력이 같게 만든다.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Resvg } from '@resvg/resvg-js'
import { LABS } from '../src/content/labs.js'
import { LEGAL } from '../src/content/legal.js'
import { colorsOf } from '../src/lib/palette.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const FONT = path.join(ROOT, 'scripts/assets/Archivo-SemiBold.ttf')
const OUT = path.join(ROOT, 'public/og')

const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))

function wrap(name) {
  if (name.length <= 22) return [name]
  return name.split(' ').reduce((a, w) => {
    if (!a.length || (a[a.length - 1] + ' ' + w).length > 22) a.push(w)
    else a[a.length - 1] += ' ' + w
    return a
  }, [])
}

function svg(name, accent) {
  const lines = wrap(name)
  // 줄이 늘어날수록 위로 올려 하단 도메인 텍스트와의 간격을 지킨다.
  const top = lines.length >= 3 ? 250 : 300
  const text = lines.map((l, i) => `<text x="80" y="${top + i * 78}" font-size="66" fill="#e6edea">${esc(l)}</text>`).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
<rect width="1200" height="630" fill="#0c1618"/>
<rect x="0" y="0" width="1200" height="6" fill="${accent}"/>
<circle cx="1010" cy="470" r="150" fill="none" stroke="${accent}" stroke-width="2" opacity="0.35"/>
<circle cx="1010" cy="470" r="95" fill="none" stroke="${accent}" stroke-width="2" opacity="0.55"/>
<circle cx="1010" cy="470" r="40" fill="${accent}" opacity="0.18"/>
<text x="80" y="150" font-size="26" fill="${accent}" letter-spacing="4">ALLGOMATH</text>
${text}
<text x="80" y="560" font-size="24" fill="#94a5a2">allgomath.com</text>
</svg>`
}

// TTF 의 family name 이 "Archivo SemiBold" 라 이 이름으로만 매칭된다.
function render(name, accent) {
  return new Resvg(svg(name, accent), {
    font: { fontFiles: [FONT], loadSystemFonts: false, defaultFontFamily: 'Archivo SemiBold' },
    fitTo: { mode: 'width', value: 1200 },
  }).render()
}

// 랜딩은 nameEn 이 사이트명이라 상단 워드마크와 겹친다. 대신 소개 문구를 쓴다.
const TITLE_OVERRIDE = { landing: 'A visual playground for algorithms and math' }

fs.mkdirSync(OUT, { recursive: true })
let n = 0
for (const c of Object.values({ ...LABS, ...LEGAL })) {
  const title = TITLE_OVERRIDE[c.key] ?? c.nameEn
  fs.writeFileSync(path.join(OUT, `${c.key}.png`), render(title, colorsOf(c.key).acc).asPng())
  n++
}
console.log(`OG 이미지 ${n}장 -> public/og/`)

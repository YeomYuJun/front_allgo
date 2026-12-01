<script setup>
import { ref, computed, onMounted, onBeforeUnmount, nextTick } from 'vue'
import { useRoute } from 'vue-router'
import { ALGOS, SORTS, AI_LABS } from '../lib/landingAlgorithms.js'
import { makeSaddle, previews, makeClassicCard } from '../lib/landingViz.js'
import { prefersReducedMotion } from '../lib/motion.js'
import { tokenColor } from '../lib/theme.js'

const route = useRoute()

const rootRef = ref(null)
const algoSecRef = ref(null)
const heroCanvas = ref(null)
const previewCanvas = ref(null)

const indexAlgos = ALGOS.filter((a) => !a.classic)
const classicAlgos = ALGOS.filter((a) => a.classic)

const activeKey = ref('plotter')
const active = computed(() => indexAlgos.find((a) => a.key === activeKey.value) || indexAlgos[0])
const navScrolled = ref(false)
const pvStat = ref('')
const hudTheta = ref('0.00')
const hudCur = ref('0.0, 0.0')

let hero = null
let current = null
let thetaTimer = null
let observer = null
let hoverMq = null
let spyMq = null
let rowObserver = null

function activate(key) {
  if (key === activeKey.value && current) return
  activeKey.value = key
  if (current) { current.stop(); current = null }
  pvStat.value = ''
  const factory = previews[key]
  if (!factory || !previewCanvas.value) return
  if (key === 'montecarlo') {
    current = factory(previewCanvas.value, (pi, n) => { pvStat.value = `π ≈ <b>${pi}</b> · n=${n}` })
  } else {
    current = factory(previewCanvas.value)
  }
  current.start()
}

// 포인터로 hover가 가능한 기기에서만 hover 프리뷰를 쓴다 (터치는 탭 = 즉시 이동)
function hoverActivate(key) { if (!hoverMq || hoverMq.matches) activate(key) }

// 터치 레이아웃에서는 hover 대신 스크롤 위치로 활성 행을 정한다
function stopRowSpy() {
  if (!rowObserver) return
  rowObserver.disconnect()
  rowObserver = null
}
function startRowSpy() {
  if (rowObserver || !rootRef.value) return
  rowObserver = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) activate(e.target.dataset.algoKey)
  }, { rootMargin: '-56% 0px -42% 0px' })
  rootRef.value.querySelectorAll('.algo-row').forEach((el) => rowObserver.observe(el))
}
function syncRowSpy() { if (spyMq && spyMq.matches) startRowSpy(); else stopRowSpy() }

function scrollToId(id) {
  const el = document.getElementById(id)
  if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function onScroll() { navScrolled.value = window.scrollY > 40 }

function onMouseMove(e) {
  const x = ((e.clientX / window.innerWidth) * 4 - 2).toFixed(1)
  const y = ((e.clientY / window.innerHeight) * -4 + 2).toFixed(1)
  hudCur.value = `${x}, ${y}`
}

const classicSecRef = ref(null)
const classicCanvases = []
let cardPreviews = []
let cardsActive = false
let cardRaf = null
let cardObserver = null

function setCardCanvas(el, i) { if (el) classicCanvases[i] = el }

function cardLoop() {
  if (cardsActive && document.visibilityState === 'visible') {
    const t = performance.now() / 1000
    for (const p of cardPreviews) p.draw(t)
  }
  cardRaf = requestAnimationFrame(cardLoop)
}

function revealCheck() {
  if (!rootRef.value) return
  const skip = document.visibilityState !== 'visible'
  rootRef.value.querySelectorAll('.reveal:not(.in)').forEach((el) => {
    const r = el.getBoundingClientRect()
    if (r.top < window.innerHeight * 0.92 && r.bottom > 0) {
      el.classList.add('in')
      if (skip) { el.style.transition = 'none'; el.style.opacity = '1'; el.style.transform = 'none' }
    }
  })
}

onMounted(() => {
  hero = makeSaddle(heroCanvas.value, {
    density: 30, autoSpin: prefersReducedMotion() ? 0 : 0.0015, rotX: -0.95, rotY: 0.4,
    scale: 1.16, alpha: 0.95, parallax: true, yShift: 0.02, xShift: 0.18, lineWidth: 1,
  })
  hero.start()

  let th = 0
  thetaTimer = setInterval(() => {
    th = (th + 0.0015 * 16) % (Math.PI * 2)
    hudTheta.value = th.toFixed(2)
  }, 16)

  window.addEventListener('mousemove', onMouseMove)
  window.addEventListener('scroll', onScroll, { passive: true })
  onScroll()

  window.addEventListener('scroll', revealCheck, { passive: true })
  window.addEventListener('resize', revealCheck)
  document.addEventListener('visibilitychange', revealCheck)
  revealCheck(); setTimeout(revealCheck, 120); setTimeout(revealCheck, 450)

  activate('plotter')

  observer = new IntersectionObserver((entries) => entries.forEach((e) => {
    if (!current) return
    if (e.isIntersecting) current.start(); else current.stop()
  }), { threshold: 0.05 })
  if (algoSecRef.value) observer.observe(algoSecRef.value)

  const cardCol = tokenColor('--pal-cyan', '#54d0ff')
  cardPreviews = classicAlgos
    .map((a, i) => (classicCanvases[i] ? makeClassicCard(classicCanvases[i], a.draw, cardCol) : null))
    .filter(Boolean)
  if (prefersReducedMotion()) {
    requestAnimationFrame(() => { for (const p of cardPreviews) p.draw(8) })
  } else {
    cardObserver = new IntersectionObserver((entries) => entries.forEach((e) => { cardsActive = e.isIntersecting }), { threshold: 0.02 })
    if (classicSecRef.value) cardObserver.observe(classicSecRef.value)
    cardRaf = requestAnimationFrame(cardLoop)
  }

  hoverMq = window.matchMedia('(hover: hover)')
  spyMq = window.matchMedia('(max-width: 900px), (hover: none)')
  spyMq.addEventListener('change', syncRowSpy)
  syncRowSpy()

  if (route.hash) nextTick(() => scrollToId(route.hash.slice(1)))
})

onBeforeUnmount(() => {
  if (hero) hero.stop()
  if (current) current.stop()
  if (thetaTimer) clearInterval(thetaTimer)
  window.removeEventListener('mousemove', onMouseMove)
  window.removeEventListener('scroll', onScroll)
  window.removeEventListener('scroll', revealCheck)
  window.removeEventListener('resize', revealCheck)
  document.removeEventListener('visibilitychange', revealCheck)
  if (observer) observer.disconnect()
  if (cardRaf) cancelAnimationFrame(cardRaf)
  if (cardObserver) cardObserver.disconnect()
  if (spyMq) spyMq.removeEventListener('change', syncRowSpy)
  stopRowSpy()
})
</script>

<template>
  <div class="landing" ref="rootRef">
    <nav :class="{ scrolled: navScrolled }">
      <a class="brand" href="#top" @click.prevent="scrollToId('top')">
        <svg class="lockup" viewBox="0 26 342 48" role="img" aria-label="AllgoMath">
          <g class="sym" transform="translate(50,50) scale(.9) translate(-50,-50)">
            <path d="M54.07,43.10 A26,26 0 1 0 54.07,56.90 A3,3 0 0 1 59.60,56.25 A13,13 0 0 0 82.42,56.21 L85.80,50.00 L82.42,43.79 A13,13 0 0 0 59.60,43.75 A3,3 0 0 1 54.07,43.10 Z"/>
            <path d="M89.80,47.60 A4,4 0 1 1 89.80,52.40 L88.00,50.00 Z"/>
          </g>
          <text x="102" y="64" font-size="42" font-weight="700">AllgoMath</text>
        </svg>
      </a>
      <div class="navlinks">
        <a href="#algorithms" @click.prevent="scrollToId('algorithms')">Algorithms</a>
        <a href="#sortings" @click.prevent="scrollToId('sortings')">Sortings</a>
        <a href="#about" @click.prevent="scrollToId('about')">About</a>
        <a class="cta" href="#algorithms" @click.prevent="scrollToId('algorithms')">Open the lab →</a>
      </div>
    </nav>

    <header class="hero" id="top">
      <canvas ref="heroCanvas" id="heroCanvas"></canvas>
      <div class="hero-inner">
        <div class="wrap">
          <div class="hero-eyebrow reveal">
            <span class="dot"></span>
            <span class="tag">Interactive visualization lab · v.2026</span>
          </div>
          <h1 class="reveal">Algorithms you can <em>reach into.</em></h1>
          <p class="lead reveal">AllgoMath renders mathematical algorithms in real time. Adjust the numbers, move the camera, and watch the structure respond — every surface, curve and sample is live.</p>
          <div class="hero-actions reveal">
            <a class="btn btn-primary" href="#algorithms" @click.prevent="scrollToId('algorithms')">Explore the index <span class="arrow">→</span></a>
            <a class="btn btn-ghost" href="#about" @click.prevent="scrollToId('about')">How it works</a>
          </div>
        </div>
      </div>
      <div class="hud">
        <span>ƒ(x,y) = <b>x² − y²</b></span>
        <span>θ <b>{{ hudTheta }}</b></span>
        <span>cursor <b>{{ hudCur }}</b></span>
      </div>
      <div class="scrollcue"><span>scroll</span><span class="ln"></span></div>
    </header>

    <main>
      <section class="algorithms wrap" id="algorithms" ref="algoSecRef">
        <div class="sec-head reveal">
          <div class="l">
            <span class="tag">Index / Algorithms</span>
            <h2>Choose a visualization</h2>
          </div>
          <p class="desc">Hover an entry to preview it live, then open the full interactive plotter with controls and camera.</p>
        </div>

        <div class="algo-layout">
          <div class="algo-list">
            <RouterLink
              v-for="a in indexAlgos"
              :key="a.key"
              :to="a.route"
              class="algo-row"
              :class="{ active: a.key === activeKey, sub: a.sub }"
              :data-theme="a.theme || null"
              :data-algo-key="a.key"
              @mouseenter="hoverActivate(a.key)"
              @focus="activate(a.key)"
            >
              <span class="idx">{{ a.idx }}</span>
              <div class="body">
                <div class="name">{{ a.name }}</div>
                <div class="meta">{{ a.meta }}</div>
              </div>
              <div class="end">
                <div class="tags"><span class="chip" v-for="t in a.tags" :key="t">{{ t }}</span></div>
                <span class="go">↗</span>
              </div>
            </RouterLink>
          </div>

          <aside class="algo-preview" :data-theme="active.theme || null">
            <div class="pv-frame">
              <div class="pv-top">
                <span class="tag">{{ active.name.toLowerCase() }}</span>
                <span class="dots"><i></i><i></i><i></i></span>
              </div>
              <div class="pv-canvas-wrap">
                <canvas ref="previewCanvas" id="previewCanvas"></canvas>
                <div class="pv-stat" v-html="pvStat"></div>
              </div>
            </div>
            <div class="pv-meta">
              <div class="pv-idx">/ {{ active.idx }}</div>
              <div class="pv-name">{{ active.name }}</div>
              <div class="pv-eq">{{ active.eq }}</div>
              <div class="pv-desc">{{ active.desc }}</div>
              <RouterLink class="pv-open" :to="active.route">Open visualization <span>→</span></RouterLink>
            </div>
          </aside>
        </div>
      </section>

      <section class="classic wrap" id="classic" ref="classicSecRef">
        <div class="sec-head reveal">
          <div class="l">
            <span class="tag">Index / Algorithms</span>
            <h2>Classic algorithms</h2>
          </div>
          <p class="desc">The textbook problems, rebuilt as live games — paint a maze, fill a table, schedule a timeline. Step through each one or let it run.</p>
        </div>
        <div class="algo-cards">
          <RouterLink v-for="(a, i) in classicAlgos" :key="a.key" :to="a.route" class="acard reveal">
            <div class="ac-canvas"><span class="ac-idx">/ {{ a.idx }}</span><canvas :ref="(el) => setCardCanvas(el, i)"></canvas></div>
            <div class="ac-body">
              <div class="ac-name">{{ a.name }}</div>
              <div class="ac-meta">{{ a.cardDesc }}</div>
              <div class="ac-eq">{{ a.eq }}</div>
              <div class="ac-open">Open <span>↗</span></div>
            </div>
          </RouterLink>
        </div>
      </section>

      <section class="sortings wrap" id="sortings">
        <div class="sec-head reveal">
          <div class="l">
            <span class="tag">Index / Sortings</span>
            <h2>Sorting algorithms</h2>
          </div>
          <p class="desc">Comparison sorts, visualized step by step with live comparison and swap counts.</p>
        </div>
        <RouterLink :to="SORTS[0].route" class="sort-card reveal" :data-theme="SORTS[0].theme || null">
          <span class="idx">{{ SORTS[0].idx }}</span>
          <div class="body">
            <div class="name">{{ SORTS[0].name }}</div>
            <div class="meta">{{ SORTS[0].meta }}</div>
          </div>
          <div class="end">
            <div class="sort-bars">
              <i style="animation-delay:0s"></i><i style="animation-delay:.15s"></i><i style="animation-delay:.3s"></i>
              <i style="animation-delay:.45s"></i><i style="animation-delay:.6s"></i><i style="animation-delay:.75s"></i>
              <i style="animation-delay:.9s"></i>
            </div>
            <div class="tags"><span class="chip" v-for="t in SORTS[0].tags" :key="t">{{ t }}</span></div>
            <span class="go">↗</span>
          </div>
        </RouterLink>
      </section>

      <section v-if="AI_LABS.length" class="sortings wrap" id="ai-labs">
        <div class="sec-head reveal">
          <div class="l">
            <span class="tag">Index / AI</span>
            <h2>AI Problem Lab</h2>
          </div>
          <p class="desc">{{ AI_LABS[0].desc }}</p>
        </div>
        <RouterLink :to="AI_LABS[0].route" class="sort-card reveal">
          <span class="idx">{{ AI_LABS[0].idx }}</span>
          <div class="body">
            <div class="name">{{ AI_LABS[0].name }}</div>
            <div class="meta">{{ AI_LABS[0].meta }}</div>
          </div>
          <div class="end">
            <div class="tags"><span class="chip" v-for="t in AI_LABS[0].tags" :key="t">{{ t }}</span></div>
            <span class="go">↗</span>
          </div>
        </RouterLink>
      </section>
    </main>

    <footer id="about">
      <div class="wrap">
        <div class="foot-grid">
          <div class="big reveal">Think in <span>functions.</span></div>
          <div class="foot-right reveal">
            <div class="tag" style="margin-bottom:6px;">Contact</div>
            <a href="mailto:yyj2046@gmail.com">yyj2046@gmail.com</a>
            <a href="#top" @click.prevent="scrollToId('top')">Back to top ↑</a>
          </div>
        </div>
        <div class="foot-bottom">
          <span>© 2026 AllgoMath — yyj2046</span>
          <span>Built with Three.js · canvas · real-time rendering</span>
        </div>
        <div class="foot-note">
          <RouterLink to="/privacy">개인정보처리방침</RouterLink>
        </div>
      </div>
    </footer>
  </div>
</template>

<style scoped>
.landing { position: relative; z-index: 1; --gutter: 40px; --nav-h: 78px; overflow-x: clip; }
a { color: inherit; text-decoration: none; }
.eq { font-family: var(--serif); font-style: italic; }
.wrap { max-width: 1280px; margin: 0 auto; padding: 0 var(--gutter); }
.tag { font-family: var(--mono); font-size: 11px; letter-spacing: .16em; text-transform: uppercase; color: var(--fg-mute); }

nav {
  position: fixed; top: 0; left: 0; right: 0; z-index: 50;
  display: flex; align-items: center; justify-content: space-between;
  padding: 18px var(--gutter); border-bottom: 1px solid transparent;
  transition: background .4s ease, border-color .4s ease, backdrop-filter .4s;
}
nav.scrolled { background: var(--glass); backdrop-filter: blur(14px); border-color: var(--line); }
.brand { display: flex; flex-direction: column; align-items: flex-start; gap: 3px; }
.brand .lockup { display: block; height: 20px; width: auto; }
.brand .lockup .sym { fill: var(--acc); }
.brand .lockup text { fill: var(--fg); }
.brand .sub { display: block; font-family: var(--mono); font-size: 11px; color: var(--fg-mute); letter-spacing: .08em; white-space: nowrap; }
.navlinks { display: flex; align-items: center; gap: 34px; }
.navlinks a { font-family: var(--mono); font-size: 12px; letter-spacing: .06em; color: var(--fg-dim); transition: color .2s; }
.navlinks a:hover { color: var(--fg); }
.navlinks a.cta { color: var(--bg); background: var(--acc); padding: 8px 16px; border-radius: 6px; font-weight: 700; white-space: nowrap; transition: transform .2s, box-shadow .2s; }
.navlinks a.cta:hover { color: var(--bg); transform: translateY(-1px); box-shadow: 0 6px 24px color-mix(in srgb, var(--acc) 22%, transparent); }

.hero { position: relative; min-height: 100vh; display: flex; align-items: center; overflow: hidden; }
#heroCanvas { position: absolute; inset: 0; width: 100%; height: 100%; z-index: 1; }
.hero::after {
  content: ""; position: absolute; inset: 0; z-index: 2; pointer-events: none;
  background:
    linear-gradient(90deg, var(--glass-strong) 0%, var(--glass) 26%, color-mix(in srgb, var(--bg) 22%, transparent) 48%, transparent 64%),
    radial-gradient(ellipse 70% 60% at 72% 50%, transparent 42%, color-mix(in srgb, var(--bg) 50%, transparent) 100%),
    linear-gradient(180deg, color-mix(in srgb, var(--bg) 60%, transparent) 0%, transparent 20%, transparent 72%, var(--bg) 100%);
}
.hero-inner { position: relative; z-index: 3; width: 100%; }
.hero-eyebrow { display: flex; align-items: center; gap: 14px; margin-bottom: 26px; }
.hero-eyebrow .dot { width: 6px; height: 6px; border-radius: 50%; background: var(--acc); box-shadow: 0 0 12px var(--acc); }
.hero h1 { font-size: clamp(44px, 8vw, 108px); font-weight: 700; line-height: .94; letter-spacing: -.035em; max-width: 14ch; }
.hero h1 em { font-style: normal; color: var(--acc); }
.hero p.lead { margin-top: 30px; max-width: 46ch; font-size: clamp(15px, 1.4vw, 18px); color: var(--fg-dim); line-height: 1.6; }
.hero-actions { display: flex; gap: 14px; margin-top: 40px; flex-wrap: wrap; }
.btn { font-family: var(--mono); font-size: 13px; letter-spacing: .03em; padding: 14px 24px; border-radius: 8px; display: inline-flex; align-items: center; gap: 10px; transition: transform .2s, background .2s, border-color .2s, box-shadow .2s; cursor: pointer; }
.btn-primary { background: var(--acc); color: var(--bg); font-weight: 700; }
.btn-primary:hover { transform: translateY(-2px); box-shadow: var(--shadow-glow); }
.btn-ghost { border: 1px solid var(--line-2); color: var(--fg); }
.btn-ghost:hover { border-color: var(--acc); color: var(--acc); }
.btn .arrow { transition: transform .2s; }
.btn:hover .arrow { transform: translateX(3px); }
.hud { position: absolute; left: var(--gutter); bottom: 34px; z-index: 3; font-family: var(--mono); font-size: 11px; color: var(--fg-mute); display: flex; gap: 26px; letter-spacing: .05em; }
.hud b { color: var(--acc); font-weight: 400; }
.scrollcue { position: absolute; right: var(--gutter); bottom: 34px; z-index: 3; font-family: var(--mono); font-size: 11px; color: var(--fg-mute); letter-spacing: .12em; display: flex; align-items: center; gap: 10px; text-transform: uppercase; }
.scrollcue .ln { width: 38px; height: 1px; background: var(--line-2); position: relative; overflow: hidden; }
.scrollcue .ln::after { content: ""; position: absolute; inset: 0; width: 14px; background: var(--acc); animation: slide 2.2s ease-in-out infinite; }
@keyframes slide { 0% { transform: translateX(-14px); } 100% { transform: translateX(38px); } }

section { position: relative; z-index: 3; }
.sec-head { display: flex; align-items: flex-end; justify-content: space-between; padding-bottom: 30px; border-bottom: 1px solid var(--line); margin-bottom: 0; flex-wrap: wrap; gap: 20px; }
.sec-head .l { display: flex; flex-direction: column; gap: 14px; }
.sec-head h2 { font-size: clamp(30px, 4.4vw, 52px); font-weight: 600; letter-spacing: -.03em; line-height: 1; }
.sec-head h2 .num { color: var(--fg-mute); font-family: var(--mono); font-size: .4em; vertical-align: super; font-weight: 400; margin-right: 10px; }
.sec-head .desc { color: var(--fg-dim); font-size: 15px; max-width: 40ch; }

.algorithms { padding-top: 140px; padding-bottom: 120px; }
.algo-layout { display: grid; grid-template-columns: 1.15fr .85fr; gap: 56px; margin-top: 56px; align-items: start; }
.algo-list { display: flex; flex-direction: column; }
.algo-row { display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: 24px; padding: 26px 8px; border-bottom: 1px solid var(--line); cursor: pointer; position: relative; transition: padding .35s cubic-bezier(.2, .7, .2, 1); }
.algo-row::before { content: ""; position: absolute; left: calc(var(--gutter) * -1); top: 0; bottom: 0; width: 2px; background: var(--acc); transform: scaleY(0); transform-origin: top; transition: transform .35s cubic-bezier(.2, .7, .2, 1); }
.algo-row.active { padding-left: 24px; }
@media (hover: hover) { .algo-row:hover { padding-left: 24px; } }
.algo-row.active::before { transform: scaleY(1); }
.algo-row .idx { font-family: var(--mono); font-size: 13px; color: var(--fg-mute); transition: color .3s; }
.algo-row.active .idx { color: var(--acc); }
.algo-row .body .name { font-size: clamp(22px, 2.4vw, 30px); font-weight: 600; letter-spacing: -.02em; transition: color .3s; line-height: 1.1; }
.algo-row.active .body .name { color: var(--acc); }
.algo-row .body .meta { font-size: 13px; color: var(--fg-dim); margin-top: 7px; transition: opacity .3s; }
.algo-row .end { display: flex; align-items: center; gap: 16px; }
.algo-row .tags { display: flex; gap: 6px; }
.algo-row .chip { font-family: var(--mono); font-size: 11px; letter-spacing: .05em; color: var(--fg-mute); border: 1px solid var(--line); padding: 4px 8px; border-radius: 20px; white-space: nowrap; }
.algo-row .go { width: 34px; height: 34px; border-radius: 50%; border: 1px solid var(--line-2); display: grid; place-items: center; color: var(--fg-dim); flex: none; transition: background .3s, color .3s, border-color .3s, transform .3s; }
.algo-row.active .go { background: var(--acc); color: var(--bg); border-color: var(--acc); transform: rotate(-45deg); }
@media (hover: hover) { .algo-row:hover .go { background: var(--acc); color: var(--bg); border-color: var(--acc); transform: rotate(-45deg); } }
.algo-row.sub { margin-left: 44px; padding-top: 18px; padding-bottom: 18px; }
.algo-row.sub::before { left: -44px; }
.algo-row.sub .body .name { font-size: clamp(17px, 1.7vw, 21px); }
.algo-row.sub .idx { font-size: 12px; }
.algo-row.sub .go { width: 28px; height: 28px; }

.algo-preview { position: sticky; top: 96px; }
.pv-frame { border: 1px solid var(--line); border-radius: 14px; background: var(--panel); overflow: hidden; position: relative; }
.pv-frame .pv-top { display: flex; align-items: center; justify-content: space-between; padding: 14px 18px; border-bottom: 1px solid var(--line); }
.pv-frame .pv-top .dots { display: flex; gap: 6px; }
.pv-frame .pv-top .dots i { width: 8px; height: 8px; border-radius: 50%; background: var(--line-2); }
.pv-canvas-wrap { position: relative; aspect-ratio: 1 / .84; background: radial-gradient(circle at 50% 45%, color-mix(in srgb, var(--acc) 5%, transparent), transparent 60%), var(--bg); }
#previewCanvas { position: absolute; inset: 0; width: 100%; height: 100%; }
.pv-stat { position: absolute; left: 14px; bottom: 12px; font-family: var(--mono); font-size: 11px; color: var(--fg-mute); letter-spacing: .04em; }
.pv-stat b { color: var(--acc); font-weight: 400; }
.pv-meta { padding: 24px 22px 26px; }
.pv-meta .pv-idx { font-family: var(--mono); font-size: 11px; color: var(--fg-mute); letter-spacing: .1em; }
.pv-meta .pv-name { font-size: 24px; font-weight: 600; letter-spacing: -.02em; margin-top: 10px; }
.pv-meta .pv-eq { font-family: var(--serif); font-style: italic; font-size: 24px; color: var(--acc); margin-top: 14px; }
.pv-meta .pv-desc { color: var(--fg-dim); font-size: 13px; line-height: 1.6; margin-top: 14px; }
.pv-meta .pv-open { margin-top: 22px; display: inline-flex; align-items: center; gap: 10px; font-family: var(--mono); font-size: 12px; color: var(--acc); letter-spacing: .04em; border: 1px solid var(--acc-ghost); background: var(--acc-ghost); padding: 11px 18px; border-radius: 8px; transition: background .2s, gap .2s; }
.pv-meta .pv-open:hover { background: color-mix(in srgb, var(--acc) 16%, transparent); gap: 14px; }

.algo-row[data-theme="amber"], .algo-preview[data-theme="amber"], .sort-card[data-theme="amber"] { --acc: var(--pal-amber); --acc-deep: #d9a437; --acc-ghost: rgba(255,200,87,.12); --theme-rot: -35deg; }
.algo-row[data-theme="cyan"], .algo-preview[data-theme="cyan"], .sort-card[data-theme="cyan"] { --acc: var(--pal-cyan); --acc-deep: #2fa8d8; --acc-ghost: rgba(84,208,255,.10); --theme-rot: 122deg; }
#previewCanvas { filter: hue-rotate(var(--theme-rot, 0deg)); }

.classic { position: relative; padding-top: 110px; padding-bottom: 120px; }
.classic::before { content: ""; position: absolute; top: 0; bottom: 0; left: 50%; width: 100vw; transform: translateX(-50%); background: var(--bg-2); border-top: 1px solid var(--line); border-bottom: 1px solid var(--line); z-index: -1; }
.algo-cards { display: grid; grid-template-columns: repeat(4, 1fr); gap: 18px; margin-top: 52px; }
.acard { --card-acc: var(--pal-cyan); display: flex; flex-direction: column; border: 1px solid var(--line); border-radius: 14px; background: var(--panel); overflow: hidden; transition: transform .3s cubic-bezier(.2,.7,.2,1), border-color .3s, box-shadow .3s; }
.acard:hover { transform: translateY(-4px); border-color: color-mix(in srgb, var(--card-acc) 45%, transparent); box-shadow: 0 16px 40px rgba(0,0,0,.42); }
.acard .ac-canvas { position: relative; aspect-ratio: 4/3; background: radial-gradient(circle at 50% 45%, color-mix(in srgb, var(--card-acc) 6%, transparent), transparent 62%), var(--bg); border-bottom: 1px solid var(--line); }
.acard canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
.acard .ac-idx { position: absolute; top: 12px; left: 14px; font-family: var(--mono); font-size: 11px; color: var(--fg-mute); letter-spacing: .1em; z-index: 2; }
.acard .ac-body { padding: 18px 18px 20px; display: flex; flex-direction: column; gap: 9px; flex: 1; }
.acard .ac-name { font-size: 15px; font-weight: 600; letter-spacing: -.01em; line-height: 1.15; }
.acard .ac-meta { font-size: 12px; color: var(--fg-dim); line-height: 1.5; flex: 1; }
.acard .ac-eq { font-family: var(--mono); font-size: 11px; color: var(--card-acc); letter-spacing: .01em; }
.acard .ac-open { margin-top: 4px; display: inline-flex; align-items: center; gap: 8px; font-family: var(--mono); font-size: 12px; color: var(--fg-mute); letter-spacing: .05em; transition: color .25s, gap .25s; }
.acard:hover .ac-open { color: var(--card-acc); gap: 13px; }
@media (max-width: 900px) { .algo-cards { grid-template-columns: 1fr 1fr; } }
@media (max-width: 560px) { .algo-cards { grid-template-columns: 1fr; } }

.sortings { padding-bottom: 130px; }
.sort-card { margin-top: 40px; border: 1px solid var(--line); border-radius: 14px; padding: 24px 30px; display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: 24px; background: linear-gradient(180deg, var(--panel), transparent); transition: border-color .3s; }
.sort-card:hover { border-color: var(--line-2); }
.sort-card .idx { font-family: var(--mono); font-size: 13px; color: var(--fg-mute); }
.sort-card .body .name { font-size: 24px; font-weight: 600; letter-spacing: -.02em; transition: color .3s; }
.sort-card:hover .body .name { color: var(--acc); }
.sort-card .body .meta { font-size: 13px; color: var(--fg-dim); margin-top: 6px; }
.sort-card .end { display: flex; align-items: center; gap: 18px; }
.sort-card .tags { display: flex; gap: 6px; }
.sort-card .chip { font-family: var(--mono); font-size: 11px; letter-spacing: .05em; color: var(--fg-mute); border: 1px solid var(--line); padding: 4px 8px; border-radius: 20px; white-space: nowrap; }
.sort-card .go { width: 34px; height: 34px; border-radius: 50%; border: 1px solid var(--line-2); display: grid; place-items: center; color: var(--fg-dim); flex: none; transition: background .3s, color .3s, border-color .3s, transform .3s; }
.sort-card:hover .go { background: var(--acc); color: var(--bg); border-color: var(--acc); transform: rotate(-45deg); }
.sort-bars { display: flex; align-items: flex-end; gap: 5px; height: 54px; }
.sort-bars i { width: 8px; background: var(--line-2); border-radius: 2px; animation: bars 2.4s ease-in-out infinite; }
@keyframes bars { 0%, 100% { height: 14px; } 50% { height: 48px; background: var(--acc-deep); } }

footer { border-top: 1px solid var(--line); padding: 70px 0 50px; position: relative; z-index: 3; }
.foot-grid { display: flex; justify-content: space-between; align-items: flex-start; gap: 40px; flex-wrap: wrap; }
.foot-grid .big { font-size: clamp(20px, 2.6vw, 30px); font-weight: 700; letter-spacing: -.03em; line-height: 1.1; }
.foot-grid .big span { color: var(--fg-mute); }
.foot-right { text-align: right; display: flex; flex-direction: column; gap: 10px; font-family: var(--mono); font-size: 12px; color: var(--fg-dim); }
.foot-right a:hover { color: var(--acc); }
.foot-bottom { margin-top: 50px; padding-top: 24px; border-top: 1px solid var(--line); display: flex; justify-content: space-between; flex-wrap: wrap; gap: 14px; font-family: var(--mono); font-size: 11px; color: var(--fg-mute); letter-spacing: .04em; }
.foot-note { margin-top: 14px; font-family: var(--mono); font-size: 11px; color: var(--fg-mute); letter-spacing: .04em; }
.foot-note a:hover { color: var(--fg-dim); }

.reveal { opacity: 0; transform: translateY(24px); transition: opacity .8s cubic-bezier(.2, .7, .2, 1), transform .8s cubic-bezier(.2, .7, .2, 1); }
.reveal.in { opacity: 1; transform: none; }

@media (max-width: 900px) {
  .algo-layout { display: flex; flex-direction: column; align-items: stretch; gap: 0; }
  .algo-preview {
    position: sticky; top: var(--nav-h); order: -1; z-index: 4;
    background: var(--bg); box-shadow: 0 12px 22px -12px rgba(0, 0, 0, .85);
    margin: 0 calc(var(--gutter) * -1) 22px;
    padding: 12px var(--gutter) 14px;
  }
  .pv-frame .pv-top { display: none; }
  .pv-canvas-wrap { aspect-ratio: 16 / 9; max-height: 30vh; }
  .pv-meta { padding: 14px 2px 0; display: flex; align-items: baseline; gap: 12px; overflow: hidden; }
  .pv-meta .pv-idx, .pv-meta .pv-name, .pv-meta .pv-eq { margin-top: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .pv-meta .pv-idx { flex: none; }
  .pv-meta .pv-name { font-size: 18px; }
  .pv-meta .pv-eq { font-size: 15px; flex-shrink: 4; margin-left: auto; text-align: right; }
  .pv-meta .pv-desc, .pv-meta .pv-open { display: none; }
  .navlinks { gap: 18px; }
  .navlinks a:not(.cta) { display: none; }
  .hud { display: none; }
  .algo-row .tags { display: none; }
}
@media (max-width: 360px) {
  .brand .sub { display: none; }
}
@media (max-width: 760px) {
  .landing { --gutter: 22px; }
  .algorithms { padding-top: 96px; padding-bottom: 84px; }
  .classic { padding-top: 84px; padding-bottom: 88px; }
  .sortings { padding-bottom: 96px; }
  .sort-card { grid-template-columns: auto 1fr; column-gap: 16px; row-gap: 18px; padding: 20px 22px; }
  .sort-card .body { min-width: 0; }
  .sort-card .tags { display: none; }
  .sort-card .end { grid-column: 1 / -1; justify-content: space-between; }
}
@media (prefers-reduced-motion: reduce) {
  .scrollcue .ln::after, .sort-bars i { animation: none; }
  .reveal { transition: none; opacity: 1; transform: none; }
}
</style>

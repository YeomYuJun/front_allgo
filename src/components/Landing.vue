<script setup>
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router'
import { prefetchRoute } from '../router/prefetch.js'
import { AI_LABS, ALL_LABS } from '../lib/landingAlgorithms.js'
import { applyPalette } from '../lib/palette.js'
import { TIME } from '../lib/motionTime.js'
import { STEP, useHomeStage } from '../composables/useHomeStage.js'
import { homeNav, toHow, toList } from '../stage/homeNav.js'
import AppButton from './ui/AppButton.vue'
import SiteFooter from './ui/SiteFooter.vue'
import Stepper from './ui/Stepper.vue'
import HowTo from './home/HowTo.vue'

// 홈은 두 화면이다. motion 은 스크롤하며 훑어보는 소개(#motion), home 은 목록(#home).
// 처음 온 사람은 motion, home 을 한 번 본 사람은 home 에서 시작한다.
const TITLE = { name: 'AllgoMath', desc: 'A visual playground for algorithms and math' }
const SEEN = 'agm-home-seen'
const AI_STEPS = ['접수', '문제 분석', '풀이 작성과 검사', '시각화']

// 소개를 다 본 사람이 이어서 볼 곳
const MORE = [
  { name: 'Breadth-First Search', en: true, desc: ALL_LABS.find((a) => a.key === 'bfs').desc, to: '/breadth-first-search' },
  ...AI_LABS.map((a) => ({ name: a.name, en: true, badge: '실험 중', desc: a.desc, to: a.route })),
  { name: '이용 방법', desc: '값 바꾸기, 단계별로 보기, 설명과 사례', to: toHow() },
]

const route = useRoute()
const router = useRouter()
const trackRef = ref(null), listRef = ref(null), sheetRef = ref(null), howRef = ref(null)
const scene = ref(0) // motion 의 장면. 0 은 첫 장면, 1~23 은 실험
const leaving = ref(false)
const hole = ref('none')
const view = computed(() => homeNav.view)
const labOf = (i) => ALL_LABS[i - 1]
const picked = computed(() => labOf(homeNav.lab))

const groups = [
  { title: '', labs: ALL_LABS.map((a, i) => ({ ...a, i: i + 1 })).filter((a) => !a.classic) },
  { title: '기본 알고리즘', labs: ALL_LABS.map((a, i) => ({ ...a, i: i + 1 })).filter((a) => a.classic) },
]

const stage = useHomeStage({
  onScene(i) { scene.value = i; applyPalette(labOf(i)?.key); if (i) prefetchRoute(labOf(i).route) },
  track: () => trackRef.value,
  list: () => listRef.value,
  sheet: () => sheetRef.value,
  demo: () => howRef.value?.demo,
})

function seen(save) {
  try {
    if (save) localStorage.setItem(SEEN, '1')
    return localStorage.getItem(SEEN)
  } catch { return null }
}

/* ---- 화면 바꾸기. 주소의 해시와 history.state 가 어느 화면의 어디인지를 정한다 ---- */
function target() {
  const s = window.history.state || {}, v = route.hash.slice(1)
  return { view: v, lab: s.lab, at: s.at, y: s.scroll?.top ?? s.y }
}
async function open(t) {
  homeNav.view = t.view
  if (t.lab) homeNav.lab = t.lab
  await nextTick()
  if (t.view === 'motion') {
    const top = t.y ?? stage.topOf(t.lab || 0)
    window.scrollTo(0, top)
    stage.enter('motion', Math.min(ALL_LABS.length, top / (STEP * window.innerHeight)))
  } else {
    seen(true)
    const list = listRef.value.offsetTop, y = t.y ?? (t.at === 'list' ? list : t.at === 'how' ? howRef.value.$el.getBoundingClientRect().top + window.scrollY : 0)
    window.scrollTo(0, homeNav.viaLink ? Math.max(y, list) : y)
    homeNav.viaLink = false
    stage.enter('home')
    applyPalette(picked.value.key)
    prefetchRoute(picked.value.route)
  }
}
function start() {
  if (route.hash === '#home' || route.hash === '#motion') return open(target())
  // 예전 주소의 구간 이름은 목록으로 보낸다
  if (route.hash === '#algorithms' || route.hash === '#sortings') return router.replace(toList(1))
  return router.replace(seen() ? { path: '/', hash: '#home' } : { path: '/', hash: '#motion' })
}
onMounted(start)
watch(() => route.hash, () => {
  if (route.path !== '/') return
  if (route.hash !== '#home' && route.hash !== '#motion') { start(); return }
  const t = target()
  if (!homeNav.view || stage.calm) { open(t); return }
  leaving.value = true
  setTimeout(() => { open(t).then(() => { leaving.value = false }) }, TIME.fade * 1000)
})

/* 실험으로 떠나기 전에 고른 것을 적어 둔다. 뒤로 오면 그 자리에서 이어진다 */
function remember(i) { window.history.replaceState({ ...window.history.state, lab: i }, '') }
onBeforeRouteLeave(() => { if (view.value === 'home') homeNav.y = window.scrollY })

/* ---- 목록 ---- */
const canHover = () => window.matchMedia('(hover: hover)').matches
function choose(i) {
  if (i === homeNav.lab) return
  homeNav.lab = i
  applyPalette(labOf(i).key)
  prefetchRoute(labOf(i).route)
}
function onRow(e, i) {
  // 손가락 화면에서는 첫 번째에 고르고 두 번째에 연다
  if (!canHover() && homeNav.lab !== i) { e.preventDefault(); choose(i); return }
  choose(i)
  remember(i)
}
const slideTo = (el) => stage.scrollTo(el.getBoundingClientRect().top + window.scrollY, TIME.scroll * 1200)

/* AI Problem Lab 의 진행 막대. 화면에 보이는 동안 첫 단계부터 차오르고, 다 차면 잠시 뒤 처음부터 다시 찬다 */
const FILL = 1.3, REST = 1.8 // 한 단계가 차는 시간과 다 찬 뒤 쉬는 시간(초)
const aiAt = ref(stage.calm ? AI_STEPS.length : 0)
const aiSteps = computed(() => AI_STEPS.map((label, i) => ({ label, state: i < Math.floor(aiAt.value) ? 'done' : i === Math.floor(aiAt.value) ? 'now' : '', part: aiAt.value % 1 })))
const vFill = {
  mounted(el) {
    if (stage.calm) return
    let raf = 0, t = 0, last = 0
    const run = (now) => {
      t = (t + Math.min(100, now - last) / 1000) % (AI_STEPS.length * FILL + REST); last = now
      aiAt.value = Math.min(AI_STEPS.length, t / FILL)
      raf = requestAnimationFrame(run)
    }
    el.fill = new IntersectionObserver(([e]) => { cancelAnimationFrame(raf); if (e.isIntersecting) { last = performance.now(); raf = requestAnimationFrame(run) } }, { threshold: 0.4 })
    el.fill.observe(el)
    el.halt = () => { el.fill.disconnect(); cancelAnimationFrame(raf) }
  },
  unmounted(el) { el.halt?.() },
}

/* 화면에 들어온 제목을 아래에서 올린다 */
const vRise = {
  mounted(el) {
    for (const t of el.matches('.rise') ? [el] : el.querySelectorAll('.rise')) {
      const o = new IntersectionObserver(([e]) => { if (e.isIntersecting) { t.classList.add('seen'); o.disconnect() } }, { threshold: 0.4 })
      o.observe(t)
    }
  },
}
</script>

<template>
  <main class="landing" :class="{ leaving }" :data-view="view">
    <div v-if="view === 'motion'">
      <div ref="trackRef" class="track" :style="{ height: `${150 + ALL_LABS.length * STEP * 100}dvh` }">
        <div class="hud">
          <div class="say" aria-live="polite">
            <Transition name="lines" :duration="{ enter: 800, leave: 320 }">
              <div v-if="scene === 0" key="title" class="block">
                <span class="ln" style="--i:0"><h1 lang="en">{{ TITLE.name }}</h1></span>
                <span class="ln" style="--i:1"><p lang="en">{{ TITLE.desc }}</p></span>
              </div>
              <div v-else :key="scene" class="block">
                <span class="ln" style="--i:0"><h2 lang="en">{{ labOf(scene).name }}</h2></span>
                <span v-if="labOf(scene).eq" class="ln" style="--i:1"><span class="agm-eq" v-html="labOf(scene).eq"></span></span>
                <span class="ln" style="--i:2"><p>{{ labOf(scene).desc }}</p></span>
              </div>
            </Transition>
          </div>
          <div class="go">
            <AppButton v-if="scene === 0" @click="stage.jump(1)">전체 훑어보기</AppButton>
            <AppButton v-else :to="labOf(scene).route" @click.capture="remember(scene)">살펴보기</AppButton>
          </div>
          <nav class="idx" aria-label="알고리즘">
            <AppButton variant="ghost" class="all" @click="router.push(toList(scene))">목록으로 가기</AppButton>
            <template v-for="g in groups" :key="g.title">
              <span v-if="g.title">{{ g.title }}</span>
              <button v-for="a in g.labs" :key="a.key" type="button" lang="en" :class="{ on: scene === a.i }" :aria-current="scene === a.i || undefined" @click="stage.jump(a.i)">{{ a.name }}</button>
            </template>
          </nav>
        </div>
      </div>
      <section class="fin agm-grid-bg">
        <div class="w">
          <div>
            <h2 v-rise class="rise" lang="en"><span>Now it’s your move.</span></h2>
            <div class="acts">
              <AppButton @click="router.push(toList(scene))">목록으로 가기</AppButton>
              <AppButton variant="ghost" @click="stage.jump(0)">처음부터 다시 보기</AppButton>
            </div>
          </div>
          <nav class="more" aria-label="이어서 볼 곳">
            <RouterLink v-for="m in MORE" :key="m.name" :to="m.to">
              <b :lang="m.en ? 'en' : undefined">{{ m.name }}</b><span v-if="m.badge" class="badge">{{ m.badge }}</span><p>{{ m.desc }}</p>
            </RouterLink>
          </nav>
        </div>
      </section>
      <SiteFooter />
    </div>

    <div v-else-if="view === 'home'">
      <section class="hero w">
        <div>
          <h1 lang="en">{{ TITLE.name }}</h1>
          <p lang="en">{{ TITLE.desc }}</p>
          <div class="acts">
            <AppButton @click="slideTo(listRef)">바로가기</AppButton>
            <AppButton variant="ghost" @click="slideTo(howRef.$el)">이용 방법</AppButton>
          </div>
        </div>
      </section>
      <section ref="listRef" class="pick w">
        <div class="list">
          <h2 lang="en">Algorithm List</h2>
          <template v-for="g in groups" :key="g.title">
            <h3 v-if="g.title">{{ g.title }}</h3>
            <div class="grp">
              <RouterLink v-for="a in g.labs" :key="a.key" :to="a.route" lang="en" class="row" :class="{ on: homeNav.lab === a.i }"
                @click.capture="onRow($event, a.i)" @mouseenter="canHover() && choose(a.i)"
                @focus="$event.target.matches(':focus-visible') && choose(a.i)">{{ a.name }}</RouterLink>
            </div>
          </template>
        </div>
        <div class="info">
          <div class="words">
            <Transition name="lines" :duration="{ enter: 800, leave: 320 }">
              <div :key="picked.key" class="block">
                <span class="ln" style="--i:0"><b lang="en">{{ picked.name }}</b></span>
                <span v-if="picked.eq" class="ln" style="--i:1"><span class="agm-eq" v-html="picked.eq"></span></span>
                <span class="ln" style="--i:2"><p>{{ picked.desc }}</p></span>
              </div>
            </Transition>
          </div>
          <AppButton class="go" :to="picked.route" @click.capture="remember(homeNav.lab)">살펴보기</AppButton>
        </div>
      </section>
      <div ref="sheetRef" class="sheet" :style="{ '--hole': hole }">
        <div class="face agm-grid-bg"></div>
        <section v-for="a in AI_LABS" :key="a.key" v-rise v-fill class="ai">
          <div>
            <div class="head"><h2 class="rise" lang="en"><span>{{ a.name }}</span></h2><span class="badge">실험 중</span></div>
            <p>{{ a.desc }}</p>
          </div>
          <Stepper :steps="aiSteps" label="진행 순서" />
          <AppButton :to="a.route" class="open">문제 넣어 보기</AppButton>
        </section>
        <HowTo ref="howRef" v-rise class="w" @hole="hole = $event" />
        <SiteFooter />
      </div>
    </div>
  </main>
</template>

<style scoped>
.landing{position:relative;z-index:2;min-height:100dvh;overflow-x:clip;transition:opacity var(--t-fade);}
.leaving{opacity:0;}
.w{margin-left:var(--side);margin-right:var(--side);}
h1,h2{font-size:48px;line-height:1.25;letter-spacing:-.02em;font-weight:700;}
.acts{display:flex;gap:12px;margin-top:32px;}

/* 글은 가려진 틈에서 올라오고, 나갈 때 더 빠르게 빠진다 */
.ln{display:block;overflow:hidden;padding-bottom:.12em;margin-bottom:-.12em;}
.ln>*{display:block;transition:transform var(--t-line) var(--ease);transition-delay:calc(var(--i)*45ms);}
.lines-enter-from .ln>*{transform:translateY(112%);}
.lines-leave-to .ln>*{transform:translateY(-112%);}
.lines-leave-active .ln>*{transition-duration:.22s;transition-delay:calc(var(--i)*12ms);}
.lines-leave-active{pointer-events:none;}
.words{position:relative;}
.block{position:absolute;left:0;bottom:0;width:100%;}
.landing :deep(.rise){overflow:hidden;}
.landing :deep(.rise span){display:block;transform:translateY(105%);transition:transform var(--t-line) var(--ease);}
.landing :deep(.rise.seen span){transform:none;}

/* motion */
.hud{position:sticky;top:0;height:100dvh;overflow:hidden;}
.say{position:absolute;left:var(--side);bottom:140px;width:min(560px,calc(100vw - 64px));}
/* 글은 장면마다 바뀌고 버튼은 같은 자리에 있다 */
.hud .go{position:absolute;left:var(--side);bottom:72px;}
.say h1{margin-bottom:12px;}
.say .agm-eq{margin-bottom:8px;}
.say p,.hero p,.info p{font-size:18px;line-height:1.7;color:var(--fg-dim);text-wrap:pretty;}
.idx{position:absolute;right:32px;top:50%;transform:translateY(-50%);display:grid;justify-items:end;}
.idx button:not(.all){display:flex;align-items:center;height:min(34px,3.3dvh);padding:0 4px;font-size:14px;color:var(--fg-dim);transition:transform .3s var(--ease),color .2s;}
.idx button:not(.all):hover{color:var(--fg);}
.idx button.on{color:var(--fg);font-weight:600;transform:translateX(-16px);}
.idx .all{margin-bottom:12px;background:var(--panel);}
.idx .all:hover{background:var(--panel-2);}
.idx span{margin-top:12px;padding:4px;font-size:13px;color:var(--fg-mute);}
.fin{position:relative;border-radius:var(--r-sheet) var(--r-sheet) 0 0;}
.fin .w{display:grid;grid-template-columns:minmax(0,5fr) minmax(0,7fr);gap:64px;align-items:center;padding:48px 0;}
.fin h2{font-size:36px;}
.fin .acts{margin-top:24px;}
.more a{display:flex;flex-wrap:wrap;align-items:center;gap:0 12px;padding:12px 0;border-top:1px solid var(--line-2);transition:background .2s,padding .3s var(--ease);}
.more a:last-child{border-bottom:1px solid var(--line-2);}
.more a:hover{background:var(--row-on);padding-left:16px;}
.more b{font-size:18px;line-height:1.5;font-weight:600;}
.more p{width:100%;font-size:14px;line-height:1.7;color:var(--fg-dim);}

/* home */
.hero{display:flex;align-items:flex-end;min-height:100dvh;padding-bottom:72px;}
.hero>div{max-width:560px;}
.hero p{margin-top:12px;}
.pick{display:grid;grid-template-columns:minmax(0,5fr) minmax(0,7fr);gap:64px;min-height:100dvh;padding:80px 0 40px;}
.pick h2{font-size:36px;margin-bottom:12px;}
.pick h3{margin:8px 0 4px 12px;font-size:14px;font-weight:500;color:var(--fg-mute);}
.row{display:flex;align-items:center;height:clamp(32px,(100dvh - 222px)/23,60px);padding:0 12px;border-radius:var(--r-ctrl);font-size:18px;font-weight:600;color:var(--fg-dim);transition:background .2s,color .2s,padding .3s var(--ease);}
.row.on{background:var(--row-on);color:var(--fg);padding-left:24px;}
/* 목록이 화면보다 아래로 이어져도 고른 것의 이름과 버튼은 화면 안에 남는다 */
.info{position:sticky;bottom:40px;align-self:end;}
.info .words{height:172px;}
.info b{font-size:32px;line-height:1.3;letter-spacing:-.01em;font-weight:700;}
.info .go{margin-top:16px;}
/* 한 열에 23줄이 들어가지 않는 높이에서는 기본 알고리즘을 둘째 열에 놓는다 */
@media (min-width:1180px) and (max-height:957px){
  .pick{grid-template-columns:minmax(0,7fr) minmax(0,5fr);}
  .list{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));grid-template-rows:auto auto 1fr;gap:0 16px;align-content:start;}
  .list h2{grid-column:1/-1;}
  .list .grp:first-of-type{grid-column:1;grid-row:2/span 2;}
  .list h3{grid-column:2;grid-row:2;margin-top:0;}
  .list .grp:last-of-type{grid-column:2;grid-row:3;}
  .row{height:clamp(32px,(100dvh - 222px)/14,60px);}
  .info .words{height:216px;}
}
.sheet{position:relative;overflow:clip;border-radius:var(--r-sheet) var(--r-sheet) 0 0;}
/* 면의 바탕. 이용 방법의 창 자리를 --hole 로 도려낸다 */
.face{position:absolute;inset:0;clip-path:var(--hole);}
.sheet>*:not(.face){position:relative;}
/* 목록과 이용 방법 사이의 영역. 전체가 버튼의 링크다. 버튼의 ::after 가 영역을 덮는다 */
.ai{display:grid;grid-template-columns:minmax(0,5fr) minmax(0,7fr);gap:32px 64px;padding:64px var(--side);border-bottom:1px solid var(--line-2);background:var(--panel-2);transition:background .2s;}
.ai:hover{background:var(--bg-2);}
.ai>div{grid-row:1/3;}
.ai .steps{align-self:center;}
/* 매 프레임 값을 주므로 막대의 전환을 끈다 */
.ai .steps :deep(.bar::before){transition:none;}
.ai .open{justify-self:end;align-self:end;}
.ai .head{display:flex;flex-wrap:wrap;align-items:center;gap:4px 12px;}
.ai h2{font-size:36px;white-space:nowrap;}
.ai p{margin-top:12px;font-size:18px;line-height:1.7;color:var(--fg-dim);text-wrap:pretty;}
.badge{padding:4px 8px;border:1px solid var(--line-2);border-radius:var(--r-chip);font-size:14px;line-height:1.4;color:var(--fg);}
.open::after{content:"";position:absolute;inset:0;}

@media (max-width:860px){
  h1,h2{font-size:32px;}
  .acts{margin-top:24px;}
  .say{width:calc(100vw - 32px);bottom:92px;}
  .hud .go{bottom:32px;}
  .say p,.hero p{font-size:16px;}
  .idx{display:none;}
  .hero{padding-bottom:32px;}
  /* 위 40% 는 그림, 아래에 이름 두 열 */
  .pick{display:flex;flex-direction:column;justify-content:flex-end;gap:12px;padding:40dvh 0 16px;}
  .pick h2{display:none;}
  .pick h3{margin:8px 0 0;font-size:13px;}
  .grp{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 8px;}
  .row{height:44px;padding:0 8px;font-size:14px;}
  .row.on{padding-left:12px;}
  .info{position:relative;bottom:auto;order:-1;align-self:stretch;}
  .info .words{height:56px;}
  .info b{font-size:24px;}
  .info .agm-eq{display:none;}
  .info .go{margin-top:8px;}
  .info p{font-size:14px;}
  .fin .w{grid-template-columns:minmax(0,1fr);gap:24px;padding:32px 0;}
  .fin h2{font-size:24px;}
  .ai{grid-template-columns:minmax(0,1fr);gap:24px;padding:48px var(--side);}
  .ai>div{grid-row:auto;}
  .ai h2{font-size:24px;}
  .ai p{font-size:16px;}
  .ai .steps{flex-direction:column;align-self:start;align-items:flex-start;gap:8px;}
  .ai .steps :deep(.bar){display:none;}
}
@media (prefers-reduced-motion:reduce){ .landing :deep(.rise span){transform:none;} }
</style>

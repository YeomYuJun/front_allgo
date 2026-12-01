<script setup>
import { computed, ref, watch, onMounted, onBeforeUnmount } from 'vue'
import { useRoute } from 'vue-router'
import { ALL_LABS } from '../lib/landingAlgorithms.js'

const route = useRoute()
const isLanding = computed(() => route.path === '/')

// 전역 API 오류 토스트 (services/api.js가 dispatch)
const apiError = ref('')
let toastTimer = null
function onApiError(e) {
  apiError.value = e.detail?.message || 'API error'
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => { apiError.value = '' }, 4000)
}

// 항목·순서·번호·경로는 ALL_LABS 정본에서 파생하고, 드롭다운 라벨만 짧은 표기로 바꾼다
const SHORT_LABELS = {
  plotter: 'Plotter', fourier: 'Fourier', fractal: 'Fractal', montecarlo: 'Monte Carlo',
  bezier: 'Bezier', flowfield: 'Flow', life: 'Life', lissajous: 'Lissajous',
  pendulum: 'Pendulum', voronoi: 'Voronoi', bfs: 'BFS', dp: 'DP', dfs: 'DFS',
  greedy: 'Greedy', fouriertransform: 'FFT', sorting: 'Sorting',
}
const links = ALL_LABS.map((a) => ({ to: a.route, label: SHORT_LABELS[a.key] || a.name, idx: a.idx }))

const menuOpen = ref(false)
const menuRef = ref(null)

function onDocClick(e) {
  if (menuOpen.value && menuRef.value && !menuRef.value.contains(e.target)) menuOpen.value = false
}
function onDocKeydown(e) {
  if (e.key === 'Escape') menuOpen.value = false
}
watch(() => route.path, () => { menuOpen.value = false })

onMounted(() => {
  window.addEventListener('agm:api-error', onApiError)
  document.addEventListener('click', onDocClick)
  document.addEventListener('keydown', onDocKeydown)
})
onBeforeUnmount(() => {
  clearTimeout(toastTimer)
  window.removeEventListener('agm:api-error', onApiError)
  document.removeEventListener('click', onDocClick)
  document.removeEventListener('keydown', onDocKeydown)
})
</script>

<template>
  <div class="agm-root agm-grid-bg">
    <nav v-if="!isLanding">
      <RouterLink to="/" class="brand" aria-label="AllgoMath 홈">
        <svg class="lockup" viewBox="0 26 342 48" role="img" aria-label="AllgoMath">
          <g fill="#c8ff00" transform="translate(50,50) scale(.9) translate(-50,-50)">
            <path d="M54.07,43.10 A26,26 0 1 0 54.07,56.90 A3,3 0 0 1 59.60,56.25 A13,13 0 0 0 82.42,56.21 L85.80,50.00 L82.42,43.79 A13,13 0 0 0 59.60,43.75 A3,3 0 0 1 54.07,43.10 Z"/>
            <path d="M89.80,47.60 A4,4 0 1 1 89.80,52.40 L88.00,50.00 Z"/>
          </g>
          <text x="102" y="64" font-size="42" font-weight="700">AllgoMath</text>
        </svg>
      </RouterLink>
      <div class="navlinks">
        <div ref="menuRef" class="algomenu">
          <button
            type="button"
            class="algotrigger"
            aria-haspopup="true"
            :aria-expanded="String(menuOpen)"
            @click="menuOpen = !menuOpen"
          >
            Algorithms <span class="chev" :class="{ open: menuOpen }">▾</span>
          </button>
          <transition name="menufade">
            <div v-if="menuOpen" class="algopanel">
              <RouterLink
                v-for="l in links"
                :key="l.to"
                :to="l.to"
                active-class="on"
                @click="menuOpen = false"
              >
                <span class="num">{{ l.idx }}</span>{{ l.label }}
              </RouterLink>
            </div>
          </transition>
        </div>
        <RouterLink :to="{ path: '/', hash: '#sortings' }">Sortings</RouterLink>
        <RouterLink :to="{ path: '/', hash: '#about' }">About</RouterLink>
        <RouterLink :to="{ path: '/', hash: '#algorithms' }" class="cta">All visualizations →</RouterLink>
      </div>
    </nav>
    <slot />
    <transition name="toastfade">
      <div v-if="apiError" class="api-toast" role="alert">API error — {{ apiError }}</div>
    </transition>
    <footer v-if="!isLanding">
      <div class="foot-bottom wrap">
        <span>AllgoMath</span>
        <span>yyj2046@gmail.com</span>
      </div>
      <div class="foot-note wrap">
        <RouterLink to="/privacy">개인정보처리방침</RouterLink>
      </div>
    </footer>
  </div>
</template>

<style scoped>
nav{position:fixed;top:0;left:0;right:0;z-index:50;display:flex;align-items:center;justify-content:space-between;padding:16px 40px;background:var(--glass);backdrop-filter:blur(14px);border-bottom:1px solid var(--line);}
.brand{display:flex;align-items:center;}
.brand .lockup{display:block;height:20px;width:auto;}
.brand .lockup text{fill:var(--fg);}
.navlinks{display:flex;align-items:center;gap:28px;}
.navlinks a{font-family:var(--mono);font-size:12px;letter-spacing:.06em;color:var(--fg-dim);transition:color .2s;}
.navlinks a:hover,.navlinks a.on{color:var(--fg);}
.navlinks a.cta{color:var(--bg);background:var(--cta);padding:8px 16px;border-radius:6px;font-weight:700;}
.algomenu{position:relative;}
.algotrigger{display:flex;align-items:center;gap:6px;font-family:var(--mono);font-size:12px;letter-spacing:.06em;color:var(--fg-dim);background:none;border:none;padding:0;cursor:pointer;transition:color .2s;}
.algotrigger:hover,.algotrigger[aria-expanded="true"]{color:var(--fg);}
.chev{font-size:11px;transition:transform .2s;}
.chev.open{transform:rotate(180deg);}
.algopanel{position:absolute;top:calc(100% + 18px);left:0;display:grid;grid-template-columns:repeat(3,minmax(120px,1fr));gap:2px 14px;padding:14px;background:var(--glass-strong);backdrop-filter:blur(14px);border:1px solid var(--line);border-radius:10px;box-shadow:0 14px 44px rgba(0,0,0,.5);}
.algopanel a{display:flex;align-items:center;padding:7px 9px;border-radius:6px;white-space:nowrap;}
.algopanel a:hover{background:rgba(255,255,255,.04);}
.algopanel a.on{color:var(--acc);}
.algopanel .num{color:var(--fg-mute);font-size:11px;margin-right:8px;}
.menufade-enter-active,.menufade-leave-active{transition:opacity .18s,transform .18s;}
.menufade-enter-from,.menufade-leave-to{opacity:0;transform:translateY(6px);}
footer{border-top:1px solid var(--line);padding:60px 0 50px;margin-top:80px;position:relative;z-index:3;}
.foot-bottom{display:flex;justify-content:space-between;flex-wrap:wrap;gap:14px;font-family:var(--mono);font-size:11px;color:var(--fg-mute);letter-spacing:.04em;max-width:1280px;margin:0 auto;padding:0 40px;}
/* .wrap은 Landing/AlgorithmLayout에서 scoped라 여기엔 안 먹는다. foot-bottom과 같은 폭을 직접 준다 */
.foot-note{max-width:1280px;margin:14px auto 0;padding:0 40px;font-family:var(--mono);font-size:11px;color:var(--fg-mute);letter-spacing:.04em;}
.foot-note a{color:inherit;text-decoration:none;}
.foot-note a:hover{color:var(--fg-dim);}
.api-toast{position:fixed;left:50%;bottom:26px;transform:translateX(-50%);z-index:80;font-family:var(--mono);font-size:12px;letter-spacing:.03em;color:var(--fg);background:var(--glass-strong);border:1px solid var(--danger);border-radius:8px;padding:11px 18px;box-shadow:0 8px 30px rgba(0,0,0,.5);}
.toastfade-enter-active,.toastfade-leave-active{transition:opacity .25s,transform .25s;}
.toastfade-enter-from,.toastfade-leave-to{opacity:0;transform:translateX(-50%) translateY(8px);}
@media (max-width:760px){ .navlinks a:not(.cta){display:none;} .navlinks .algomenu{display:none;} }
</style>

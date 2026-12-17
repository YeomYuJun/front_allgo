<script setup>
import { computed, ref, onMounted, onBeforeUnmount } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { homeNav, toList, toMotion, toTop } from '../stage/homeNav.js'
import StageCanvas from '../components/stage/StageCanvas.vue'
import SiteFooter from '../components/ui/SiteFooter.vue'

const route = useRoute()
const router = useRouter()
const isLanding = computed(() => route.path === '/')
const onHome = computed(() => isLanding.value && homeNav.view === 'home')

// 전역 API 오류 알림 (services/api.js 가 보낸다). 스스로 실패를 보여 주는 화면은 보내지 않는다
const apiError = ref(false)
let toastTimer = null
function onApiError() {
  apiError.value = true
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => { apiError.value = false }, 4000)
}

// 로고: 홈에서는 맨 위로, 다른 화면에서는 홈으로
function goTop() {
  if (onHome.value) window.scrollTo({ top: 0, behavior: 'smooth' })
  else router.push(toTop())
}
// 홈의 두 화면을 오간다. 다른 페이지에서는 제목 앞의 ListLink 로 돌아간다
function swap() {
  if (onHome.value) { router.push(toMotion(window.scrollY > window.innerHeight * 0.5 ? homeNav.lab : 1)); return }
  router.push(toList(homeNav.lab))
}

onMounted(() => window.addEventListener('agm:api-error', onApiError))
onBeforeUnmount(() => {
  clearTimeout(toastTimer)
  window.removeEventListener('agm:api-error', onApiError)
})
</script>

<template>
  <div class="agm-root" :class="{ 'agm-grid-bg': !isLanding }">
    <StageCanvas />
    <nav :class="{ over: isLanding, away: isLanding && homeNav.deep, quiet: isLanding && homeNav.view === 'motion' }" aria-label="사이트">
      <a href="/#home" class="brand" aria-label="AllgoMath 홈" @click.prevent="goTop">
        <svg class="lockup" viewBox="0 26 342 48" role="img" aria-label="AllgoMath">
          <g class="sym" transform="translate(50,50) scale(.9) translate(-50,-50)">
            <path d="M54.07,43.10 A26,26 0 1 0 54.07,56.90 A3,3 0 0 1 59.60,56.25 A13,13 0 0 0 82.42,56.21 L85.80,50.00 L82.42,43.79 A13,13 0 0 0 59.60,43.75 A3,3 0 0 1 54.07,43.10 Z"/>
            <path d="M89.80,47.60 A4,4 0 1 1 89.80,52.40 L88.00,50.00 Z"/>
          </g>
          <text x="102" y="64" font-size="42" font-weight="700">AllgoMath</text>
        </svg>
      </a>
      <button v-if="isLanding" type="button" class="swap" @click="swap">{{ onHome ? '전체 훑어보기' : '목록으로 가기' }}</button>
    </nav>
    <slot />
    <transition name="toastfade">
      <p v-if="apiError" class="api-toast" role="alert">서버에서 결과를 받지 못했습니다. 잠시 뒤 다시 시도해 주세요</p>
    </transition>
    <SiteFooter v-if="!isLanding" class="foot" />
  </div>
</template>

<style scoped>
nav{position:absolute;inset:0 0 auto;z-index:30;display:flex;align-items:center;justify-content:space-between;height:72px;padding:0 32px;pointer-events:none;transition:transform .3s var(--ease);}
nav>*{pointer-events:auto;}
nav.over{position:fixed;}
/* 목록을 지나 내려가면 내비를 올려 글과 겹치지 않게 한다 */
nav.away:not(:focus-within){transform:translateY(-100%);}
.brand{display:flex;align-items:center;height:44px;}
.lockup{display:block;height:22px;width:auto;}
.lockup .sym{fill:var(--acc);}
.lockup text{fill:var(--fg);font-family:var(--sans);}
.swap{min-height:44px;padding:0 4px;font-size:16px;font-weight:500;color:var(--fg);}
.swap:hover{color:var(--acc);}
/* 소개 화면에서는 오른쪽 이름 목록 위의 "목록으로 가기" 를 쓴다 */
.quiet .swap{visibility:hidden;}
.api-toast{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:80;width:max-content;max-width:calc(100vw - 32px);font-size:14px;color:var(--fg);background:var(--glass-strong);border:1px solid var(--danger);border-radius:var(--r-ctrl);padding:12px 16px;}
.toastfade-enter-active,.toastfade-leave-active{transition:opacity .2s;}
.toastfade-enter-from,.toastfade-leave-to{opacity:0;}
/* 내용이 짧은 화면에서도 바닥글을 맨 아래에 둔다 */
.agm-root{display:flex;flex-direction:column;min-height:100dvh;}
.foot{margin-top:auto;}
@media (max-width:860px){
  nav{height:56px;padding:0 16px;}
  .quiet .swap{visibility:visible;}
}
</style>

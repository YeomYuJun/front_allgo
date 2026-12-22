<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { ALL_LABS, AI_LAB_ENABLED } from '../lib/landingAlgorithms.js'
import AppButton from './ui/AppButton.vue'
import ListLink from './ui/ListLink.vue'

// 없는 주소로 들어왔을 때의 화면. 요청한 경로를 사이트의 경로 목록(정렬됨)에서 이분 탐색해
// 끝내 찾지 못하는 과정을 보여 주고, 그 경로가 들어갈 자리의 앞뒤 페이지로 가는 링크를 준다.
const STEP_MS = 1100

const route = useRoute()
const pages = [
  ...ALL_LABS.map((a) => ({ path: a.route, name: a.name })),
  ...(AI_LAB_ENABLED ? [{ path: '/ai-problem-lab', name: 'AI Problem Lab' }] : []),
  { path: '/privacy', name: '개인정보처리방침' },
].sort((a, b) => (a.path < b.path ? -1 : 1))

// 화면에 쓰는 요청 경로. 길면 줄이고, 비교는 줄이기 전의 값으로 한다
const target = computed(() => route.path)
const shown = computed(() => (target.value.length > 48 ? `${target.value.slice(0, 47)}…` : target.value))

/* 이분 탐색의 매 비교를 { lo, hi, mid, before } 로 남긴다. before 는 요청 경로가 mid 보다 앞이라는 뜻 */
function searchSteps(list, key) {
  const steps = []
  let lo = 0
  let hi = list.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const before = key < list[mid].path
    steps.push({ lo, hi, mid, before })
    if (before) hi = mid - 1
    else lo = mid + 1
  }
  return { steps, at: lo }
}

const search = computed(() => searchSteps(pages, target.value))
const total = computed(() => search.value.steps.length)
// step 은 지금까지 끝낸 비교 수. total 이면 탐색이 끝난 상태다
const step = ref(0)
const done = computed(() => step.value >= total.value)
const cur = computed(() => (done.value ? null : search.value.steps[step.value]))
// 지금 남은 범위. 끝나면 lo 가 hi 를 넘어 범위가 없다
const range = computed(() => {
  if (cur.value) return { lo: cur.value.lo, hi: cur.value.hi }
  const last = search.value.steps[total.value - 1]
  return last.before ? { lo: last.lo, hi: last.mid - 1 } : { lo: last.mid + 1, hi: last.hi }
})
const at = computed(() => search.value.at)
const near = computed(() => [pages[at.value - 1], pages[at.value]].filter(Boolean))

const status = computed(() => {
  if (done.value) return `${total.value}번 비교했지만 찾지 못했습니다`
  const m = pages[cur.value.mid].path
  return cur.value.before ? `${m} 보다 앞입니다. 뒤쪽 절반은 제외합니다` : `${m} 보다 뒤입니다. 앞쪽 절반은 제외합니다`
})

function rowState(i) {
  if (cur.value && i === cur.value.mid) return 'mid'
  return i >= range.value.lo && i <= range.value.hi ? 'in' : 'out'
}
function mark(i) {
  if (done.value) return ''
  const out = []
  if (i === range.value.lo) out.push('lo')
  if (i === cur.value.mid) out.push('mid')
  if (i === range.value.hi) out.push('hi')
  return out.join(' = ')
}

let timer = 0
function stop() {
  clearInterval(timer)
  timer = 0
}
function play() {
  stop()
  step.value = 0
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    step.value = total.value
    return
  }
  timer = setInterval(() => {
    step.value += 1
    if (done.value) stop()
  }, STEP_MS)
}
function next() {
  stop()
  if (!done.value) step.value += 1
}

let prevTitle = ''
let robots = null
onMounted(() => {
  prevTitle = document.title
  document.title = '페이지를 찾을 수 없습니다 | AllgoMath'
  // 없는 주소가 검색에 잡히지 않게 한다. 다른 페이지로 가면 usePageMeta 가 이 메타를 지운다
  robots = document.head.querySelector('meta[name="robots"]')
  if (!robots) {
    robots = document.createElement('meta')
    robots.setAttribute('name', 'robots')
    document.head.appendChild(robots)
  }
  robots.setAttribute('content', 'noindex')
  play()
})
watch(target, play)
onBeforeUnmount(() => {
  stop()
  if (prevTitle) document.title = prevTitle
})
</script>

<template>
  <article class="nf">
    <header>
      <ListLink />
      <h1>페이지를 찾을 수 없습니다</h1>
      <p class="sub"><code>{{ shown }}</code> 주소를 경로 목록에서 이분 탐색했지만 없었습니다.</p>
    </header>

    <section class="stage" aria-label="경로 목록에서 요청한 주소를 이분 탐색하는 그림">
      <p class="eq" aria-hidden="true">mid = ⌊(lo + hi) / 2⌋</p>
      <ol class="rows">
        <template v-for="(p, i) in pages" :key="p.path">
          <li v-if="done && i === at" class="gap"><code>{{ shown }}</code><span>목록에 없는 주소입니다</span></li>
          <li class="row" :class="`is-${rowState(i)}`">
            <span class="idx">{{ i }}</span>
            <code>{{ p.path }}</code>
            <span class="name">{{ p.name }}</span>
            <span class="mark">{{ mark(i) }}</span>
          </li>
        </template>
        <li v-if="done && at === pages.length" class="gap"><code>{{ shown }}</code><span>목록에 없는 주소입니다</span></li>
      </ol>
      <div class="foot">
        <dl class="read">
          <div><dt>비교</dt><dd>{{ Math.min(step + (done ? 0 : 1), total) }} / {{ total }}</dd></div>
          <div><dt>남은 범위</dt><dd>{{ done ? '없음' : `${range.lo} ~ ${range.hi}` }}</dd></div>
        </dl>
        <p class="status" role="status">{{ status }}</p>
      </div>
    </section>

    <div class="bar">
      <div class="left">
        <AppButton variant="plain" @click="play">다시 찾기</AppButton>
        <AppButton variant="plain" :disabled="done" @click="next">다음 비교</AppButton>
      </div>
      <div class="right">
        <template v-if="done">
          <AppButton v-for="p in near" :key="p.path" variant="ghost" :to="p.path">{{ p.name }}</AppButton>
        </template>
        <AppButton to="/">목록으로 가기</AppButton>
      </div>
    </div>
  </article>
</template>

<style scoped>
.nf{position:relative;z-index:2;width:100%;max-width:calc(1200px + var(--side) * 2);margin:0 auto;padding:96px var(--side) 96px;}
header{margin-bottom:24px;}
h1{font-size:32px;line-height:1.3;font-weight:700;letter-spacing:-.01em;color:var(--fg);}
.sub{margin-top:8px;font-size:14px;line-height:1.7;color:var(--fg-dim);}
code{font-family:var(--mono);font-size:14px;color:var(--fg);overflow-wrap:anywhere;}

.stage{background:var(--panel);border-radius:var(--r-panel) var(--r-panel) 0 0;padding:24px;}
.eq{font-family:var(--serif);font-style:italic;font-size:24px;line-height:1.3;color:var(--fg);margin-bottom:16px;}

.rows{list-style:none;margin:0;padding:0;display:grid;gap:2px;}
.row{display:grid;grid-template-columns:32px minmax(0,280px) 1fr auto;align-items:center;gap:12px;min-height:28px;padding:0 12px;border:1px solid transparent;border-radius:var(--r-ctrl);background:var(--canvas-cell);transition:background .2s,opacity .2s,border-color .2s;}
.idx{font-family:var(--num);font-size:13px;font-variant-numeric:tabular-nums;color:var(--fg-mute);}
.mark{font-family:var(--serif);font-style:italic;font-size:16px;color:var(--fg);min-width:96px;text-align:right;}
.row.is-out{background:transparent;}
.name{font-size:14px;line-height:1.6;color:var(--fg-dim);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.row.is-out code,.row.is-out .name{color:var(--fg-mute);}
.row.is-mid{border-color:var(--fg);}
/* 요청한 경로가 들어갈 자리. 강조색은 이 줄 하나에만 쓴다 */
.gap{display:grid;grid-template-columns:1fr auto;align-items:center;gap:12px;min-height:36px;margin:4px 0;padding:0 12px 0 56px;border-top:2px solid var(--acc);border-bottom:2px solid var(--acc);}
.gap code{color:var(--acc);}
.gap span{font-size:14px;color:var(--fg);}

.foot{display:flex;align-items:flex-end;justify-content:space-between;gap:24px;margin-top:24px;}
.read{display:flex;gap:32px;margin:0;}
.read dt{font-size:13px;line-height:1.4;color:var(--fg-mute);}
.read dd{font-family:var(--num);font-size:24px;font-weight:600;line-height:1.3;font-variant-numeric:tabular-nums;color:var(--fg);}
.status{font-size:14px;line-height:1.6;color:var(--fg-dim);text-align:right;}

.bar{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:12px 24px;background:var(--panel-2);border-radius:0 0 var(--r-panel) var(--r-panel);}
.left,.right{display:flex;align-items:center;gap:8px;flex-wrap:wrap;}

@media (max-width:860px){
  .nf{padding:72px 16px 64px;}
  h1{font-size:24px;}
  .stage{padding:16px;}
  .eq{font-size:18px;}
  .row{grid-template-columns:24px 1fr auto;gap:8px;padding:0 8px;}
  .name{display:none;}
  .mark{min-width:0;font-size:14px;}
  .gap{grid-template-columns:1fr;padding:6px 8px 6px 40px;gap:0;}
  .foot{flex-direction:column;align-items:flex-start;gap:12px;}
  .status{text-align:left;}
  .bar{padding:12px 16px;}
  .right{width:100%;}
}
</style>

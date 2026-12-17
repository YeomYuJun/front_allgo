<script setup>
// 장 목록. 연출 설정(VITE_AI_DIRECT, 개발 서버는 ?direct=on)이 켜진 키트 기록에서 구성 notes 마다 장을 나눠 보인다.
// 장은 지금 재생 중인 봉투(envelope, 직접 입력 재생 포함)로 계산한다. 장을 누르면 그 장의 첫 프레임으로 옮긴다. "구간마다 멈춤" 이 켜져 있으면 재생 중 장 경계에서 멈춘다.
import { computed, ref, watch } from 'vue'
import { chapters, directOn } from '@allgomath/scenekit/scene/direct.js'

const props = defineProps({
  S: { type: Object, required: true },
  lab: { type: Object, default: null },
  stat: { type: Object, default: null },
  envelope: { type: Object, default: null },
})

const pauseEach = ref(false)
const total = computed(() => (props.stat && Number.isInteger(props.stat.total) ? props.stat.total : 0))
const head = computed(() => (props.stat && Number.isInteger(props.stat.frame) ? props.stat.frame : 0))

/* 프레임 줄 번호만 읽는 재생 정보(장 계산에는 상태 복원이 필요 없다) */
function linesOnly(env) {
  const frames = (env && env.frames) || []
  return { total: frames.length, line: (k) => (frames[k - 1] && Number.isInteger(frames[k - 1].line) ? frames[k - 1].line : null) }
}

/*
 * 지금 재생 중인 기록의 장. envelope prop 이 있으면 그 봉투를 쓴다. 없으면 프레임 수로 고르고,
 * 프레임 수가 같은 예제가 여럿이고 장이 서로 다르면 어느 기록인지 알 수 없어 ambiguous 로 둔다.
 */
const result = computed(() => {
  const S = props.S
  const notes = S && S.composition && Array.isArray(S.composition.notes) ? S.composition.notes : []
  if (!directOn() || !S || S.record !== 'kit' || !notes.length) return { list: [], ambiguous: false }
  if (props.envelope && Array.isArray(props.envelope.frames)) return { list: chapters(linesOnly(props.envelope), notes), ambiguous: false }
  if (!total.value) return { list: [], ambiguous: false }
  const envs = (S.envelopes || []).filter((e) => e && Array.isArray(e.frames) && e.frames.length === total.value)
  const lists = envs.map((e) => chapters(linesOnly(e), notes))
  if (!lists.length) return { list: [], ambiguous: false }
  const sig = (l) => JSON.stringify(l.map((c) => [c.k, c.text]))
  if (lists.some((l) => sig(l) !== sig(lists[0]))) return { list: [], ambiguous: true }
  return { list: lists[0], ambiguous: false }
})

const current = computed(() => {
  let idx = -1
  result.value.list.forEach((c, i) => { if (c.k <= head.value) idx = i })
  return idx
})

function go(c) {
  if (props.lab) props.lab.seek(c.k)
}

// 구간마다 멈춤: 재생 중 직전 위치와 지금 위치 사이에 장의 시작이 있으면 그 프레임에 멈춘다(첫 프레임 장은 빼고)
watch(head, (now, before) => {
  if (!pauseEach.value || !props.lab || !props.lab.isPlaying() || !(now > before)) return
  const hit = result.value.list.find((c) => c.k > 1 && c.k > before && c.k <= now)
  if (hit) props.lab.seek(hit.k)
})
</script>

<template>
  <section v-if="result.list.length || result.ambiguous" class="ap-chapters" aria-label="장 목록">
    <div class="row">
      <b>실행 구간</b>
      <label class="muted"><input v-model="pauseEach" type="checkbox"> 구간마다 멈춤</label>
    </div>
    <p v-if="result.ambiguous" class="muted">단계 수가 같은 예제가 여러 개라서 지금 재생 중인 기록의 구간을 알 수 없습니다.</p>
    <ol v-else>
      <li v-for="(c, i) in result.list" :key="c.k">
        <button type="button" :class="{ on: i === current }" :aria-current="i === current ? 'step' : undefined" @click="go(c)">
          <span class="k">{{ c.k }}</span>{{ c.text }}
        </button>
      </li>
    </ol>
  </section>
</template>

<style scoped>
.ap-chapters { border: 1px solid var(--line); border-radius: 8px; padding: 12px 14px; display: flex; flex-direction: column; gap: 8px; font-size: 13px; }
.row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.row b { font-family: var(--num); font-size: 12px; letter-spacing: .04em; }
.muted { font-family: var(--num); font-size: 12px; color: var(--fg-mute); }
.row label { margin-left: auto; display: inline-flex; align-items: center; gap: 6px; cursor: pointer; }
ol { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
button { width: 100%; text-align: left; background: none; border: 0; border-left: 3px solid var(--line); padding: 4px 10px; color: var(--fg-dim); font: inherit; cursor: pointer; }
button.on { border-left-color: var(--acc); color: var(--fg); }
.k { font-family: var(--num); font-size: 11px; color: var(--fg-mute); margin-right: 8px; }
</style>

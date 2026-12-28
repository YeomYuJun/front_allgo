<script setup>
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import AlgorithmLayout from './ui/AlgorithmLayout.vue'
import AppButton from './ui/AppButton.vue'
import ApplicationCards from './ui/ApplicationCards.vue'
import LabExplain from './ui/LabExplain.vue'
import RangeField from './ui/RangeField.vue'
import SegControl from './ui/SegControl.vue'
import ToggleControl from './ui/ToggleControl.vue'
import Transport from './ui/Transport.vue'
import StageBar from './stage/StageBar.vue'
import StageSlot from './stage/StageSlot.vue'
import { useLabHotkeys } from '../composables/useLabHotkeys.js'
import { useLabStage } from '../composables/useLabStage.js'
import { curve as fetchCurve, rsa as fetchRsa, sha as fetchSha } from '../services/cryptoApi.js'
import {
  CURVE_PRIMES, RSA_PRIMES, camOf, clipBytes, createCryptoLab, curveTrack, exponentsFor, nearestOnCurve, nudgeText,
  rsaTrack, sees, shaTrack, singular, stepCam, targetFrame, toData, toScreen, viewOf,
} from '../lib/cryptoLab.js'
import { stage } from '../stage/stage.js'
import { clamp, num } from '../stage/points.js'
import { textRoom } from '../stage/flat/cells.js'
import { paintCrypto } from '../stage/flat/crypto.js'
import APP_CARDS from '../content/applications/crypto.js'
import { LABS } from '../content/labs.js'

const content = LABS['/cryptography']
const TABS = [
  { value: 'curve', label: '타원곡선' },
  { value: 'rsa', label: 'RSA' },
  { value: 'sha', label: 'SHA-256' },
]
const RUN = { curve: 'kP 계산하기', rsa: '암호화하고 복호화하기', sha: '해시 계산하기' }
const START_HOLD = 0.6 // 재생을 시작할 때 전체를 보인 채 기다리는 시간(초)
// 다음 단계의 자리가 화면에 다 들어오고 시점이 그 구간의 배율의 1/NEAR_ZOOM 까지 좁혀지면 다음 단계로 넘어간다.
// 그때까지 재생은 단계의 끝에서 기다린다. 길어도 STEP_WAIT 초
const STEP_WAIT = 3.5, NEAR_ZOOM = 1.6
const PICK_NEAR = 28 // 유한체에서 누른 자리와 점 사이의 거리(px)의 상한

const stageRef = ref(null)
const tab = ref('curve')
const speed = ref(4)
const follow = ref(true)
// 타원곡선
const finite = ref(false)
const a = ref(-1)
const b = ref(1)
const primeAt = ref(1)
const k = ref(13)
const px = ref(0)
const upper = ref(true)
// RSA
const rsaP = ref(RSA_PRIMES.indexOf(61))
const rsaQ = ref(RSA_PRIMES.indexOf(53))
const expAt = ref(exponentsFor(61, 53).indexOf(17))
const m = ref(65)
// SHA-256
const message = ref('AllgoMath')

const data = shallowRef(null) // 지금 그림의 응답: { tab, result, track }
const stat = ref({})
const slow = ref(false)
const failed = ref(false)
const blocked = ref(false) // 지금 a, b 로는 곡선의 덧셈을 정의할 수 없어 요청하지 않았다

const lab = createCryptoLab({ onStat: (s) => { stat.value = s } })
lab.setSpeed(speed.value)

const prime = computed(() => CURVE_PRIMES[primeAt.value])
const modulus = computed(() => RSA_PRIMES[rsaP.value] * RSA_PRIMES[rsaQ.value])
const exponents = computed(() => exponentsFor(RSA_PRIMES[rsaP.value], RSA_PRIMES[rsaQ.value]))
const exponent = computed(() => exponents.value[Math.min(expAt.value, exponents.value.length - 1)])

/* ---- 그림 ---- */
let cam = null, held = false, fontOn = false, entered = false, opened = 0, waited = 0, lastPos = 0
let basePoint = null // 유한체에서 고른 P. null 이면 서버가 고른다
let lastMessage = null // 바로 앞에 해시를 구한 입력

const sizeOf = () => { const el = stageRef.value?.ink; return el ? [el.clientWidth, el.clientHeight] : stage.size() }
const opening = () => lab.isPlaying() && lab.view.pos === 0 && opened < START_HOLD
function camTarget() {
  const d = data.value
  if (!d) return null
  const [w, h] = sizeOf()
  return camOf(targetFrame(d.track, { ...lab.view, opening: opening() }, follow.value), w, h, textRoom(w))
}
/* 곧 시작할 단계를 지금 시점으로 볼 수 있는가. 재생은 이것이 참이 될 때까지 단계의 끝에서 기다린다 */
function nextInSight() {
  const d = data.value, pos = lab.view.pos, n = Number.isInteger(pos) ? pos : Math.floor(pos) + 1
  const view = d && follow.value && n < d.track.legs.length ? viewOf(d.track, n) : null
  if (!view || !cam) return true
  const [w, h] = sizeOf(), room = textRoom(w)
  return sees(cam, w, h, room, d.track.legs[n].frame) && cam.k * NEAR_ZOOM >= camOf(view.frame, w, h, room).k
}

const plot = useLabStage(stageRef, {
  lab: 'crypto',
  tick(dt, calm) {
    // 점이 자리를 잡은 뒤에 재생한다. 첫 단계를 떠나기 전에는 전체를 보인 채 잠깐 기다린다
    // 재생 위치가 뒤로 갔으면(다시 실행, 처음으로, 새 응답) 첫머리부터 다시 센다
    if (lab.view.pos < lastPos) { opened = 0; waited = 0 }
    if (stage.state.m >= 1 && stage.state.docked && lab.isPlaying()) {
      if (lab.view.pos > 0) opened = START_HOLD
      if (!calm && opening()) opened += dt
      else {
        const wait = !calm && waited < STEP_WAIT && !nextInSight(), before = lab.view.pos
        lab.tick(dt, calm, wait)
        waited = wait && lab.view.pos === before ? waited + dt : 0
      }
    }
    lastPos = lab.view.pos
    const to = camTarget()
    // 끌고 있는 동안 시점이 움직이면 손가락 아래의 좌표가 달라지므로 멈춰 둔다
    if (!to || held) return null
    if (!cam || calm) { cam = to; return null }
    const [w, h] = sizeOf()
    cam = stepCam(cam, to, dt, Math.min(w, h))
    // 차이가 화면 화소 하나보다 작아지면 목표에 맞춰 다시 그리기를 멈춘다
    if (Math.abs(cam.k / to.k - 1) < 1e-4 && Math.hypot(cam.x - to.x, cam.y - to.y) * to.k < 0.05) cam = to
    return null
  },
  inkKey: () => [fontOn, lab.version, lab.view.pos, lab.view.phase, cam && [cam.x, cam.y, cam.k]],
  paint(c, w, h) {
    const d = data.value
    if (d) paintCrypto(c, w, h, { tab: d.tab, data: d.result, track: d.track, cam, pos: lab.view.pos, phase: lab.view.phase })
  },
  down(x, y) { held = true; pick(x, y, false) },
  drag(x, y) { pick(x, y, true) },
  up() { held = false },
  key(e) {
    const d = data.value
    if (!d || d.tab === 'sha' || !e.key.startsWith('Arrow')) return false
    // 같은 키를 쓰는 페이지 단축키(다음 단계)가 함께 눌리지 않게 한다
    e.stopPropagation()
    const side = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0, by = e.shiftKey ? 5 : 1
    if (d.tab === 'rsa') { if (side) m.value = clamp(m.value + side * (e.shiftKey ? 10 : 1), 0, modulus.value - 1); return !!side }
    if (d.result.field === 'real') {
      if (side) px.value = nearestOnCurve(a.value, b.value, clamp(px.value + side * by * 0.05, -10, 10))
      else upper.value = e.key === 'ArrowUp'
      return true
    }
    if (!side) return false
    const list = d.result.points, at = list.findIndex((p) => p[0] === d.result.base[0] && p[1] === d.result.base[1])
    setBase(list[(at + side + list.length) % list.length])
    return true
  },
})

function setBase(p) { basePoint = [p[0], p[1]]; schedule() }
function pick(x, y, dragging) {
  const d = data.value
  if (!d || !cam || d.tab === 'sha') return
  const [w, h] = sizeOf(), room = textRoom(w), [u, v] = toData(cam, w, h, room, x, y)
  if (d.tab === 'rsa') { m.value = clamp(Math.round(u), 0, modulus.value - 1); return }
  if (d.result.field === 'real') {
    px.value = nearestOnCurve(a.value, b.value, clamp(Math.round(u * 100) / 100, -10, 10))
    upper.value = v >= 0
    return
  }
  if (dragging) return
  let best = null, near = PICK_NEAR
  for (const p of d.result.points) {
    const s = toScreen(cam, w, h, room, p), far = Math.hypot(s[0] - x, s[1] - y)
    if (far < near) { near = far; best = p }
  }
  if (best) setBase(best)
}

/* ---- 응답 ---- */
let busy = false, again = false, playNext = true, timer = null, slowTimer = null, gone = false

function build() {
  if (tab.value === 'curve') {
    const p = finite.value ? prime.value : 0
    if (singular(a.value, b.value, p)) return null
    const [x, y] = finite.value ? (basePoint || [null, null]) : [px.value, upper.value ? 1 : -1]
    const body = { field: finite.value ? 'finite' : 'real', a: a.value, b: b.value, p, k: k.value, x, y }
    return { tab: 'curve', send: (config) => fetchCurve(body, config), track: curveTrack }
  }
  if (tab.value === 'rsa') {
    const body = { p: RSA_PRIMES[rsaP.value], q: RSA_PRIMES[rsaQ.value], e: exponent.value, m: Math.min(m.value, modulus.value - 1) }
    return { tab: 'rsa', send: (config) => fetchRsa(body, config), track: rsaTrack }
  }
  const body = { message: message.value, compare: lastMessage !== null && lastMessage !== message.value ? lastMessage : null }
  return { tab: 'sha', send: (config) => fetchSha(body, config), track: shaTrack }
}

// 한 번에 하나만 요청하고, 기다리는 동안 값이 또 바뀌면 끝난 뒤 마지막 값으로 한 번 더 요청한다
async function load() {
  clearTimeout(timer)
  if (busy) { again = true; return }
  const req = build()
  blocked.value = !req
  if (!req) return
  busy = true
  if (!slowTimer) slowTimer = setTimeout(() => { slow.value = true }, 400)
  const play = playNext
  playNext = false
  try {
    const result = await req.send({ quiet: true })
    if (gone) return
    if (req.tab === 'sha') lastMessage = result.message
    if (req.tab === 'curve' && result.field === 'finite') basePoint = result.base
    const tabChanged = data.value?.tab !== req.tab || data.value.result.field !== result.field
    data.value = { tab: req.tab, result, track: req.track(result) }
    lab.setTrack(data.value.track, play)
    // 탭이나 체(실수, 유한체)가 바뀌면 좌표의 크기가 수십에서 수백 배 달라진다. 옮겨 가지 않고 새 그림의 목표에 바로 둔다
    if (!cam || tabChanged) cam = camTarget()
    failed.value = false
  } catch (e) {
    console.error('Cryptography request failed:', e)
    failed.value = true
    playNext = playNext || play
  } finally {
    busy = false
    // 응답을 받지 못해도 무대의 면은 보인다
    if (!entered && !gone) { entered = true; plot.enter() }
    if (again && !gone) { again = false; load() } else { clearTimeout(slowTimer); slowTimer = null; slow.value = false }
  }
}
// 같은 순간에 바뀐 값들과 슬라이더를 끄는 동안의 값들은 요청 하나로 묶는다
function schedule() { clearTimeout(timer); timer = setTimeout(load, 120) }

watch(tab, () => { lab.pause(); playNext = true; schedule() })
// 곡선이나 체가 바뀌면 앞에서 고른 P 는 새 곡선 위의 점이 아니다
watch([finite, a, b, primeAt], () => {
  basePoint = null
  if (!finite.value && !singular(a.value, b.value)) px.value = nearestOnCurve(a.value, b.value, px.value)
  schedule()
})
watch([k, px, upper, rsaP, expAt, m, message], schedule)
watch(rsaQ, schedule)
// p 와 q 는 달라야 한다. 같아지면 방금 바꾸지 않은 쪽을 옆 소수로 옮긴다
watch(rsaP, (v) => { if (v === rsaQ.value) rsaQ.value = v ? v - 1 : v + 1 })
watch(rsaQ, (v) => { if (v === rsaP.value) rsaP.value = v ? v - 1 : v + 1 })
watch(modulus, (n) => { if (m.value > n - 1) m.value = n - 1 })
watch(speed, (v) => lab.setSpeed(v))

onMounted(() => {
  load()
  // 겹친 글자의 글꼴이 늦게 오면 다시 그린다
  document.fonts?.load('500 14px Pretendard', 'P 해시').then(() => { fontOn = true })
})
onBeforeUnmount(() => { gone = true; clearTimeout(timer); clearTimeout(slowTimer) })

/* ---- 실행 ---- */
function run() {
  if (failed.value) { playNext = true; load(); return }
  lab.run()
}
const toggle = () => (lab.isPlaying() ? lab.pause() : lab.play())
useLabHotkeys({ onPlayPause: toggle, onReset: lab.reset, onStepForward: lab.step })

function setMessage(e) {
  const text = clipBytes(e.target.value)
  if (text !== e.target.value) e.target.value = text
  message.value = text
}
function nudge() { message.value = nudgeText(message.value); playNext = true }

function applyPreset(p) {
  tab.value = p.tab
  speed.value = p.speed
  follow.value = p.follow
  if (p.tab === 'curve') {
    finite.value = p.finite
    a.value = p.a
    b.value = p.b
    primeAt.value = Math.max(0, CURVE_PRIMES.indexOf(p.prime))
    k.value = p.k
    px.value = p.x
    upper.value = p.upper
  } else if (p.tab === 'rsa') {
    rsaP.value = RSA_PRIMES.indexOf(p.p)
    rsaQ.value = RSA_PRIMES.indexOf(p.q)
    expAt.value = Math.max(0, exponentsFor(p.p, p.q).indexOf(p.e))
    m.value = p.m
  } else {
    lastMessage = p.before
    message.value = p.message
  }
  playNext = true
  schedule()
  window.scrollTo({ top: 0, behavior: plot.calm ? 'auto' : 'smooth' })
}

/* ---- 글 ---- */
const shown = computed(() => data.value?.tab || tab.value)
const result = computed(() => data.value?.result)
const nameOf = (n) => (n === 1 ? 'P' : `${n}P`)
// 식의 한 항. 계수가 0 이면 쓰지 않고, x 의 계수가 1 이면 숫자를 쓰지 않는다
const term = (v, x) => (v ? ` ${v < 0 ? '−' : '+'} ${x && Math.abs(v) === 1 ? '' : Math.abs(v)}${x}` : '')
const eq = computed(() => {
  if (shown.value === 'rsa') return 'c = m<sup>e</sup> mod n'
  if (shown.value === 'sha') return 'H = SHA-256(M)'
  return `y² = x³${term(a.value, 'x')}${term(b.value, '')}${finite.value ? ` (mod ${prime.value})` : ''}`
})
const domain = computed(() => {
  const r = result.value
  if (!r) return ''
  if (shown.value === 'rsa') return `n = ${r.n}, e = ${r.e}, d = ${r.d}`
  if (shown.value === 'sha') return `입력 ${r.bytes}바이트`
  return r.field === 'finite' ? `점 ${r.order}개(무한원점 포함), k = ${r.k}` : `실수 위의 곡선, k = ${r.k}`
})
const hint = computed(() => {
  if (shown.value === 'rsa') return '누르면 그 자리의 평문을 고릅니다'
  if (shown.value === 'sha') return ''
  return finite.value ? '점을 누르면 P 가 됩니다' : '곡선 위를 끌면 P 가 옮겨집니다'
})
const label = computed(() => {
  if (shown.value === 'rsa') return '평문마다의 암호문 산점도와 반복 제곱의 중간값. 좌우 방향키로 평문을 바꿉니다'
  if (shown.value === 'sha') return 'SHA-256 의 라운드마다의 상태를 이은 경로와 해시의 자리'
  return '타원곡선과 점의 덧셈 작도. 좌우 방향키로 P 를 옮깁니다'
})

const pair = (p, digits) => (p ? `(${num(p[0], digits)}, ${num(p[1], digits)})` : '무한원점')
const reads = computed(() => {
  const s = stat.value, d = data.value, r = d?.result
  if (!d) return [{ k: '단계', v: '-', acc: true }]
  const done = d.track.legs.slice(0, s.step), steps = { k: '단계', v: `${s.step} / ${s.total}`, acc: true }
  if (d.tab === 'curve') {
    const now = s.step ? done[s.step - 1].sum : r.base
    return [steps, { k: '지금 점', v: pair(now, r.field === 'finite' ? 0 : 2) },
      { k: '두 배', v: `${done.filter((l) => l.op === 'double').length}번` }, { k: '더하기', v: `${done.filter((l) => l.op === 'add').length}번` }]
  }
  if (d.tab === 'rsa') {
    return [steps, { k: '지금 점', v: pair([r.m, s.step ? done[s.step - 1].value : r.m], 0) },
      { k: '곱셈', v: `${s.step}번` }, { k: '하나씩 곱하면', v: `${r.e - 1 + r.d - 1}번` }]
  }
  const at = d.track.legs[Math.max(0, s.step - 1)].path[s.step ? 1 : 0]
  return [{ k: '라운드', v: `${Math.min(s.step, 64)} / 64`, acc: true }, { k: '지금 점', v: pair(at, 3) },
    { k: '달라진 비트', v: s.phase === 'done' && r.other ? `${r.changedBits} / 256` : '-' }]
})

// 숫자 뒤의 조사. 끝자리를 읽은 소리의 받침으로 고른다(1, 7, 8 은 ㄹ 받침이라 '로')
const eul = (v) => (/[013678]$/.test(String(v)) ? '을' : '를')
const ro = (v) => (/[036]$/.test(String(v)) ? '으로' : '로')
function curveStatus(s, r) {
  const now = s.now
  if (s.phase === 'ready') return 'kP 계산하기를 누르면 P 에서 시작합니다'
  if (s.phase === 'done') {
    if (!r.result) return `${r.k}P 는 무한원점입니다. 직선이 세로가 되어 곡선과 다시 만나지 않았습니다`
    return `${r.k}P 를 두 배 ${r.doubles}번과 더하기 ${r.adds}번으로 구했습니다. P 를 하나씩 더하면 ${r.k - 1}번입니다`
  }
  if (!now) return ''
  if (!now.from) return '무한원점에 P 를 더하면 P 입니다'
  if (!now.third) return '직선이 세로라 곡선과 다시 만나지 않습니다. 합은 무한원점입니다'
  const turn = r.field === 'finite' ? `y 를 ${r.p} − y 로 바꿔` : 'x축에 대칭해'
  if (now.op === 'double') return `${nameOf(now.multiple / 2)} 의 접선이 곡선과 다시 만나는 점을 ${turn} ${nameOf(now.multiple)} 를 얻습니다`
  return `${nameOf(now.multiple - 1)} 와 P 를 잇는 직선이 곡선과 다시 만나는 점을 ${turn} ${nameOf(now.multiple)} 를 얻습니다`
}
function rsaStatus(s, r) {
  const now = s.now
  if (s.phase === 'ready') return '암호화하고 복호화하기를 누르면 m 에서 시작합니다'
  if (s.phase === 'done') return `m = ${r.m} ${eul(r.m)} ${r.e}제곱한 나머지가 c = ${r.c} 이고, c 를 ${r.d}제곱한 나머지는 다시 ${r.m} 입니다`
  if (!now) return ''
  const base = now.part === 'encrypt' ? 'm' : 'c', head = now.part === 'encrypt' ? '암호화' : '복호화'
  return now.op === 'square'
    ? `${head}: ${now.prev} ${eul(now.prev)} 제곱해 ${r.n} ${ro(r.n)} 나눈 나머지는 ${now.value} 입니다(${base} 의 ${now.exponent}제곱)`
    : `${head}: ${now.prev} 에 ${base} 를 곱해 ${r.n} ${ro(r.n)} 나눈 나머지는 ${now.value} 입니다(${base} 의 ${now.exponent}제곱)`
}
function shaStatus(s, r) {
  const now = s.now
  if (s.phase === 'ready') return '해시 계산하기를 누르면 처음 상태에서 시작합니다'
  if (s.phase === 'done') {
    return r.other && r.other.hex !== r.digest.hex
      ? `입력이 바뀌어 해시 256비트 중 ${r.changedBits}비트가 달라졌습니다. 해시의 앞 16자리는 ${r.digest.hex.slice(0, 16)} 입니다`
      : `해시의 앞 16자리는 ${r.digest.hex.slice(0, 16)} 입니다`
  }
  if (!now) return ''
  return now.final ? '마지막 상태에 처음 상태를 더해 해시를 만듭니다' : `라운드 ${now.round} 의 상태의 앞 16자리는 ${now.hex.slice(0, 16)} 입니다`
}
const status = computed(() => {
  if (failed.value) return '서버에서 결과를 받지 못했습니다'
  if (blocked.value) return '이 a, b 에서는 4a³ + 27b² 이 0 이 되어 곡선에 뾰족한 점이 생깁니다. 점의 덧셈을 정의할 수 없습니다'
  if (slow.value) return '계산하고 있습니다'
  const d = data.value
  if (!d) return ''
  return { curve: curveStatus, rsa: rsaStatus, sha: shaStatus }[d.tab](stat.value, d.result)
})
const tone = computed(() => (failed.value ? 'danger' : blocked.value ? 'warn' : ''))
const primeFmt = (i) => String(CURVE_PRIMES[i])
const rsaFmt = (i) => String(RSA_PRIMES[i])
const expFmt = (i) => String(exponents.value[Math.min(i, exponents.value.length - 1)])
</script>

<template>
  <AlgorithmLayout :title="content.heading" :subtitle="content.subtitle">
    <template #stage>
      <StageSlot ref="stageRef" flat :draws="shown !== 'sha'" :eq="eq" :domain="domain" :hint="hint"
        :reads="reads" :status="status" :tone="tone" :label="label" />
      <StageBar more-label="값 설정">
        <template #pick><SegControl v-model="tab" :options="TABS" label="계산" /></template>
        <template #acts><AppButton @click="run">{{ failed ? '다시 시도' : RUN[tab] }}</AppButton></template>
        <template #fields>
          <Transport inline toggle :playing="!!stat.playing" :speed="speed" :speed-min="1" :speed-max="12"
            @play="lab.play" @pause="lab.pause" @step="lab.step" @reset="lab.reset" @update:speed="speed = $event" />
          <RangeField v-if="tab === 'curve'" v-model="k" inline :min="2" :max="64" :step="1" label="곱하는 수 k" />
          <RangeField v-if="tab === 'rsa'" v-model="m" inline :min="0" :max="modulus - 1" :step="1" label="평문 m" />
          <label v-if="tab === 'sha'" class="msg">
            <span>입력</span>
            <input type="text" :value="message" maxlength="55" spellcheck="false" autocomplete="off" @input="setMessage" />
          </label>
        </template>
        <template #toggles>
          <ToggleControl v-if="tab === 'curve'" v-model="finite" label="유한체로 보기" />
          <ToggleControl v-model="follow" label="시점이 따라가기" />
        </template>
        <template #more>
          <template v-if="tab === 'curve'">
            <RangeField v-model="a" inline :min="-5" :max="5" :step="1" label="a" />
            <RangeField v-model="b" inline :min="-5" :max="5" :step="1" label="b" />
            <RangeField v-if="finite" v-model="primeAt" inline :min="0" :max="CURVE_PRIMES.length - 1" :step="1" label="소수 p" :format="primeFmt" />
          </template>
          <template v-else-if="tab === 'rsa'">
            <RangeField v-model="rsaP" inline :min="0" :max="RSA_PRIMES.length - 1" :step="1" label="소수 p" :format="rsaFmt" />
            <RangeField v-model="rsaQ" inline :min="0" :max="RSA_PRIMES.length - 1" :step="1" label="소수 q" :format="rsaFmt" />
            <RangeField v-model="expAt" inline :min="0" :max="exponents.length - 1" :step="1" label="공개 지수 e" :format="expFmt" />
          </template>
          <AppButton v-else variant="plain" @click="nudge">한 글자 바꾸기</AppButton>
        </template>
      </StageBar>
    </template>

    <template #explain>
      <LabExplain :text="content.explain" />
      <ApplicationCards :cards="APP_CARDS" @apply="applyPreset" />
    </template>
  </AlgorithmLayout>
</template>

<style scoped>
/* 입력 칸: 조작대(--panel-2) 위에서 무대와 같은 가장 어두운 면을 쓴다 */
.msg{display:flex;align-items:center;gap:8px;font-size:14px;color:var(--fg-dim);}
.msg input{width:240px;height:44px;padding:0 12px;border:1px solid var(--line-2);border-radius:var(--r-ctrl);background:var(--panel);color:var(--fg);font-family:var(--mono);font-size:14px;}
.msg input:focus-visible{outline:2px solid var(--fg);outline-offset:2px;}
@media (max-width:860px){ .msg{width:100%;} .msg input{flex:1;width:auto;min-width:0;} }
</style>

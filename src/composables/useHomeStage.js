// 홈의 두 화면(motion 과 home)이 스크롤과 고른 실험에 따라 점 무대의 그림을 정한다.
import { onBeforeUnmount, onMounted } from 'vue'
import { TIME } from '../lib/motionTime.js'
import { HOME_KEYS } from '../stage/homeViews.js'
import { homeNav } from '../stage/homeNav.js'
import { stage } from '../stage/stage.js'

export const STEP = 0.9 // 장면 사이의 거리(화면 높이의 배수)
const LAST = HOME_KEYS.length - 1
const clamp01 = (x) => Math.max(0, Math.min(1, x))
const ease = (u) => (u < 0.5 ? 4 * u ** 3 : 1 - (2 - 2 * u) ** 3 / 2)

/**
 * @param {object} page
 * @param {(i:number) => void} page.onScene  motion 에서 보이는 장면이 바뀜. 0 은 첫 장면
 * @param {() => HTMLElement|null} page.track  motion 의 스크롤 구간
 * @param {() => HTMLElement|null} page.list  home 의 목록 구간
 * @param {() => HTMLElement|null} page.sheet  home 의 아래에서 올라오는 면
 * @param {() => object|null} page.demo  이용 방법의 창(useHomeDemo)
 */
export function useHomeStage(page) {
  const { state: st, calm } = stage, vh = () => window.innerHeight
  let pos = 0, smooth = 0, scene = -1
  let timed = false // 스크롤 위치가 아니라 시간으로 옮겨 가는 중
  let direct = null // 멀리 건너뛸 때의 목적지. 사이의 장면을 거치지 않는다
  let job = 0

  const topOf = (i) => i * STEP * vh()
  function show(i) { if (i !== scene) { scene = i; page.onScene(i) } }

  /* b 까지 ms 동안 스크롤한다. 도중에 사람이 스크롤하면 멈춘다 */
  function scrollTo(b, ms) {
    const a = window.scrollY, t0 = performance.now(), id = ++job
    return new Promise((ok) => {
      const f = (t) => {
        if (id !== job) return ok(false)
        const u = calm ? 1 : clamp01((t - t0) / ms)
        window.scrollTo(0, a + (b - a) * ease(u))
        return u < 1 ? requestAnimationFrame(f) : ok(true)
      }
      requestAnimationFrame(f)
    })
  }
  async function jump(i) {
    const far = Math.abs(topOf(i) - window.scrollY) / vh()
    if (far > 1.3) { direct = i; timed = true }
    await scrollTo(topOf(i), TIME.scroll * 1000 + Math.min(500, far * 50))
    direct = null
  }
  function interrupt(e) {
    if (e.type === 'keydown' && !/Arrow|Page|Home|End| /.test(e.key)) return
    job++
    direct = null
  }

  function motionFrame(dt, k) {
    pos += (Math.min(LAST, Math.max(0, window.scrollY / (STEP * vh()))) - pos) * k(9)
    const i = Math.min(LAST - 1, Math.floor(pos)), b = clamp01((pos - i - 0.2) / 0.6), at = i + (calm ? Math.round(b) : b), near = direct ?? Math.round(at)
    if (timed) {
      show(near)
      stage.need(HOME_KEYS[near])
      if (stage.walk(HOME_KEYS[near], dt) && direct === null) { timed = false; smooth = near }
    } else {
      smooth += (at - smooth) * k(14)
      if (Math.abs(at - smooth) < 0.0005) smooth = at
      const j = Math.min(LAST - 1, Math.floor(smooth))
      stage.need(HOME_KEYS[j])
      stage.between(HOME_KEYS[j], HOME_KEYS[j + 1], smooth - j)
      show(Math.round(at))
    }
    const bottom = page.track()?.getBoundingClientRect().bottom ?? vh()
    driver.dim = window.innerWidth > 860 ? (bottom / vh() - 0.4) / 0.6 : (bottom / vh() - 0.55) / 0.45
    return bottom > 0
  }

  function homeFrame(dt, clock) {
    const demo = page.demo(), open = !!demo?.on
    if (open) demo.tick(dt, clock)
    const key = (open && demo.want) || (window.scrollY > vh() * 0.4 ? HOME_KEYS[homeNav.lab] : 'hero')
    driver.tool = open && !!demo.want
    stage.need(key)
    stage.walk(key, dt)
    const listTop = page.list()?.offsetTop ?? 0
    homeNav.deep = window.scrollY > listTop + 40
    // 아래의 면이 올라오면 그림을 어둡게 해 글과 겹쳐 보이지 않게 한다
    driver.dim = open ? 1 : 1 - (window.scrollY - listTop - 40) / vh() / 0.35
    stage.look('window', open)
    return open || (page.sheet()?.getBoundingClientRect().top ?? 1) >= 0
  }

  const driver = {
    tool: false,
    lab: false,
    dim: 1,
    frame(dt, clock) {
      const k = (r) => (calm ? 1 : 1 - Math.exp(-dt * r)), home = homeNav.view === 'home'
      st.side += ((home && window.scrollY > vh() * 0.4 ? 1 : 0) - st.side) * k(7)
      if (Math.abs(st.side - Math.round(st.side)) < 0.001) st.side = Math.round(st.side)
      if (home) return homeFrame(dt, clock)
      driver.tool = false
      stage.look('window', false)
      return motionFrame(dt, k)
    },
    after() { if (homeNav.view === 'home' && driver.tool) page.demo()?.ink() },
    restore() { page.demo()?.restore() },
  }

  const EVENTS = ['wheel', 'touchstart', 'keydown']
  onMounted(() => {
    for (const n of EVENTS) window.addEventListener(n, interrupt, { passive: true })
    stage.use(driver)
    stage.undock(true)
    stage.startShapes()
  })
  onBeforeUnmount(() => {
    job++
    for (const n of EVENTS) window.removeEventListener(n, interrupt)
    stage.look('window', false)
    stage.look('names', false)
    homeNav.deep = false
    stage.release(driver)
  })

  return {
    calm, topOf, scrollTo, jump,
    /* 보이는 화면을 바꾼 뒤에 부른다. motion 은 i 번째 장면에서 시작한다 */
    enter(view, i = 0) {
      job++
      direct = null
      stage.look('names', view === 'motion')
      if (view !== 'motion') return
      pos = smooth = i
      timed = !!st.to
      scene = -1
      show(Math.round(i))
    },
  }
}

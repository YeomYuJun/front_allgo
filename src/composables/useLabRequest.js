// 단계별로 되풀이해 보는 알고리즘의 요청. 0.4초를 넘으면 slow, 실패하면 failed 가 켜진다.
import { onBeforeUnmount, ref } from 'vue'

/**
 * @param {(body:object, config:object) => Promise<object>} send  서비스 함수
 * @returns {{ slow, failed, ask: (body:() => object) => Promise<object> }}
 */
export function useLabRequest(send) {
  const slow = ref(false), failed = ref(false)
  let waiting = 0, timer = null, gone = false

  // 기다리는 동안 보낼 값이 바뀌면 끝난 뒤 마지막 값으로 다시 요청한다
  async function ask(body) {
    waiting++
    timer ??= setTimeout(() => { slow.value = true }, 400)
    try {
      for (;;) {
        const sent = JSON.stringify(body()), result = await send(JSON.parse(sent), { quiet: true })
        if (gone || sent === JSON.stringify(body())) { failed.value = false; return result }
      }
    } catch (e) {
      failed.value = true
      throw e
    } finally {
      if (!--waiting) { clearTimeout(timer); timer = null; slow.value = false }
    }
  }
  onBeforeUnmount(() => { gone = true; clearTimeout(timer) })
  return { slow, failed, ask }
}

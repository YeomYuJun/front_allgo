<script setup>
import AppButton from './ui/AppButton.vue'

// 화면을 띄우지 못했을 때 라우트 화면 자리에 나오는 안내. lib/pageFailure.js 가 언제 띄울지 정한다
defineProps({ kind: { type: String, required: true } })

function reload() {
  location.reload()
}
function home() {
  location.assign('/')
}
</script>

<template>
  <article class="pf" role="alert">
    <h1>화면을 불러오지 못했습니다</h1>
    <p v-if="kind === 'load'">페이지 파일을 받지 못했습니다. 인터넷 연결을 확인한 뒤 새로 고쳐 주세요.</p>
    <p v-else>화면을 그리는 중에 오류가 났습니다. 새로 고쳐도 같으면 아래 메일로 알려 주세요.</p>
    <div class="acts">
      <AppButton @click="reload">새로 고침</AppButton>
      <AppButton variant="ghost" @click="home">목록으로 가기</AppButton>
    </div>
  </article>
</template>

<style scoped>
.pf{position:relative;z-index:2;width:100%;max-width:calc(1200px + var(--side) * 2);margin:0 auto;padding:96px var(--side) 96px;min-height:60vh;}
h1{font-size:32px;line-height:1.3;font-weight:700;letter-spacing:-.01em;color:var(--fg);}
p{margin-top:12px;font-size:18px;line-height:1.7;color:var(--fg-dim);text-wrap:pretty;}
.acts{display:flex;gap:8px;flex-wrap:wrap;margin-top:32px;}
@media (max-width:860px){ .pf{padding:72px 16px 64px;} h1{font-size:24px;} p{font-size:16px;} }
</style>

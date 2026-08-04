<script setup>
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { LEGAL } from '../content/legal.js'

const route = useRoute()
const page = computed(() => LEGAL[route.path] ?? null)
</script>

<template>
  <article v-if="page" class="legal wrap">
    <header>
      <RouterLink to="/" class="back">AllGoMath</RouterLink>
      <h1>{{ page.nameKo }}</h1>
      <p class="sub">{{ page.subtitle }}</p>
    </header>
    <!-- 정적 상수 문자열이라 사용자 입력이 섞이지 않는다 -->
    <div class="body" v-html="page.bodyHtml" />
  </article>
</template>

<style scoped>
.legal{max-width:780px;margin:0 auto;padding:72px 24px 120px;}
header{border-bottom:1px solid var(--line);padding-bottom:28px;margin-bottom:36px;}
.back{font-family:var(--mono);font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:var(--acc);text-decoration:none;}
h1{font-size:30px;margin:18px 0 8px;color:var(--fg);letter-spacing:-.01em;}
.sub{font-family:var(--mono);font-size:12px;color:var(--fg-mute);letter-spacing:.04em;}

.body{color:var(--fg-dim);font-size:15px;line-height:1.85;}
.body :deep(.lead){font-size:16.5px;color:var(--fg);margin-bottom:22px;}
.body :deep(h2){font-size:16px;color:var(--fg);margin:44px 0 14px;padding-top:8px;letter-spacing:-.005em;}
.body :deep(p){margin:0 0 14px;}
.body :deep(strong){color:var(--fg);font-weight:600;}
.body :deep(a){color:var(--acc);}
.body :deep(code){font-family:var(--mono);font-size:12.5px;color:var(--acc);background:rgba(255,255,255,.04);padding:1px 5px;border-radius:4px;}
.body :deep(ul),.body :deep(ol){margin:0 0 16px;padding-left:22px;}
.body :deep(li){margin-bottom:7px;}
.body :deep(li > ul){margin-top:7px;}
.body :deep(table){width:100%;border-collapse:collapse;margin:0 0 20px;font-size:14px;}
.body :deep(th),.body :deep(td){border-bottom:1px solid var(--line);padding:9px 12px 9px 0;text-align:left;vertical-align:top;}
.body :deep(th){font-family:var(--mono);font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:var(--fg-mute);font-weight:400;}
.body :deep(.effective){margin-top:36px;padding-top:20px;border-top:1px solid var(--line);font-family:var(--mono);font-size:12px;color:var(--fg-mute);}

@media (max-width:640px){
  .legal{padding:48px 20px 90px;}
  h1{font-size:24px;}
  .body :deep(table){font-size:13px;}
}
</style>

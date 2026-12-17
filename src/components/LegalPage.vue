<script setup>
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { LEGAL } from '../content/legal.js'
import ListLink from './ui/ListLink.vue'

const route = useRoute()
const page = computed(() => LEGAL[route.path] ?? null)
</script>

<template>
  <article v-if="page" class="legal wrap">
    <header>
      <ListLink />
      <h1>{{ page.nameKo }}</h1>
      <p class="sub">{{ page.subtitle }}</p>
    </header>
    <!-- 정적 상수 문자열이라 사용자 입력이 섞이지 않는다 -->
    <div class="body" v-html="page.bodyHtml" />
  </article>
</template>

<style scoped>
.legal{position:relative;z-index:2;max-width:780px;margin:0 auto;padding:96px 24px 96px;}
header{border-bottom:1px solid var(--line-2);padding-bottom:24px;margin-bottom:32px;}
h1{font-size:32px;line-height:1.3;color:var(--fg);letter-spacing:-.01em;}
.sub{margin-top:8px;font-size:14px;color:var(--fg-mute);}

.body{color:var(--fg-dim);font-size:16px;line-height:1.8;}
.body :deep(.lead){color:var(--fg);margin-bottom:24px;}
.body :deep(h2){font-size:18px;font-weight:600;color:var(--fg);margin:48px 0 12px;}
.body :deep(p){margin:0 0 16px;}
.body :deep(strong){color:var(--fg);font-weight:600;}
.body :deep(a){color:var(--fg);text-decoration:underline;text-underline-offset:4px;}
.body :deep(code){font-family:var(--mono);font-size:14px;color:var(--fg);background:var(--fill);padding:0 4px;border-radius:var(--r-ctrl);}
.body :deep(ul),.body :deep(ol){margin:0 0 16px;padding-left:24px;}
.body :deep(li){margin-bottom:8px;}
.body :deep(li > ul){margin-top:8px;}
.body :deep(table){width:100%;border-collapse:collapse;margin:0 0 24px;font-size:14px;}
.body :deep(th),.body :deep(td){border-bottom:1px solid var(--line);padding:8px 12px 8px 0;text-align:left;vertical-align:top;}
.body :deep(th){color:var(--fg-mute);font-weight:500;}
.body :deep(.effective){margin-top:32px;padding-top:24px;border-top:1px solid var(--line-2);font-size:14px;color:var(--fg-mute);}
@media (max-width:860px){ .legal{padding:72px 16px 64px;} h1{font-size:24px;} }
</style>

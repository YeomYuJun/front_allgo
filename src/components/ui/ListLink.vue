<script setup>
import { useRoute, useRouter } from 'vue-router'
import { ALL_LABS } from '../../lib/landingAlgorithms.js'
import { homeNav, toList } from '../../stage/homeNav.js'

// 홈의 목록으로 돌아가는 링크. 홈을 떠날 때의 스크롤 위치로 가고, 지금 보던 알고리즘이 골라져 있다.
const route = useRoute()
const router = useRouter()
function go(e) {
  if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
  e.preventDefault()
  homeNav.viaLink = true
  // 바로 앞 화면이 목록이면 뒤로 간다. 기록에 같은 화면이 쌓이지 않는다
  if (window.history.state?.back === '/#home') { router.back(); return }
  const i = ALL_LABS.findIndex((a) => a.route === route.path) + 1
  router.push(toList(i || homeNav.lab, homeNav.y))
}
</script>

<template><a href="/#home" lang="en" @click="go">Algorithm List</a></template>

<style scoped>
a{display:inline-flex;align-items:center;min-height:44px;margin:-10px 0;font-size:16px;line-height:1.5;font-weight:500;white-space:nowrap;color:var(--fg-dim);transition:color .2s;}
a:hover{color:var(--fg);text-decoration:underline;text-underline-offset:4px;}
</style>

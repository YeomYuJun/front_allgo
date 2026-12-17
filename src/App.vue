<template>
  <MainLayout>
    <router-view v-slot="{ Component }">
      <Transition name="page" mode="out-in" @enter="onEnter">
        <component :is="Component" />
      </Transition>
    </router-view>
  </MainLayout>
</template>

<script setup>
import MainLayout from './layout/MainLayout.vue';
import { endPageSwap } from './lib/pageSwap.js';

// 새 화면은 맨 위에서 시작한다. 뒤로 가기의 이전 위치는 router 의 scrollBehavior 가 이어서 맞춘다
function onEnter() {
  window.scrollTo(0, 0);
  endPageSwap();
}
</script>

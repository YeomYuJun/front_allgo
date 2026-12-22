<template>
  <MainLayout>
    <PageFailure v-if="pageFailure.kind" :kind="pageFailure.kind" />
    <router-view v-else v-slot="{ Component }">
      <Transition name="page" mode="out-in" @enter="onEnter">
        <component :is="Component" />
      </Transition>
    </router-view>
  </MainLayout>
</template>

<script setup>
import MainLayout from './layout/MainLayout.vue';
import { onErrorCaptured } from 'vue';
import { endPageSwap } from './lib/pageSwap.js';
import PageFailure from './components/PageFailure.vue';
import { pageFailure, reportFailure, isRenderFailure } from './lib/pageFailure.js';

// 화면을 만드는 중에 난 예외는 빈 화면으로 남기지 않고 실패 화면으로 바꾼다. 버튼 처리기 같은 다른 예외는 그대로 둔다
onErrorCaptured((err, _vm, info) => {
  if (!isRenderFailure(info)) return true;
  console.error(err);
  reportFailure('render');
  return false;
});

// 새 화면은 맨 위에서 시작한다. 뒤로 가기의 이전 위치는 router 의 scrollBehavior 가 이어서 맞춘다
function onEnter() {
  window.scrollTo(0, 0);
  endPageSwap();
}
</script>

<!-- 본문과 다른 면을 화면 폭 전체에 깐다 -->
<template>
  <footer>
    <span>© 2026 AllgoMath</span>
    <a href="mailto:yyj2046@gmail.com">yyj2046@gmail.com</a>
    <RouterLink to="/privacy">개인정보처리방침</RouterLink>
  </footer>
</template>

<style scoped>
footer{position:relative;z-index:2;display:flex;justify-content:space-between;gap:24px;padding:24px var(--side);background:var(--panel-2);font-size:14px;color:var(--fg-mute);}
footer>*{display:inline-flex;align-items:center;min-height:44px;}
a:hover{color:var(--fg);}
@media (max-width:860px){ footer{flex-wrap:wrap;gap:0 24px;padding:16px var(--side);} }
</style>

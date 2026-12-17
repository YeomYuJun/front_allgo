<template>
  <footer>
    <span>© 2026 AllgoMath</span>
    <a href="mailto:yyj2046@gmail.com">yyj2046@gmail.com</a>
    <RouterLink to="/privacy">개인정보처리방침</RouterLink>
  </footer>
</template>

<style scoped>
footer{position:relative;z-index:2;display:flex;justify-content:space-between;gap:24px;margin:0 var(--side);padding:32px 0 48px;font-size:14px;color:var(--fg-mute);}
footer>*{display:inline-flex;align-items:center;min-height:44px;}
a:hover{color:var(--fg);}
@media (max-width:860px){ footer{flex-wrap:wrap;gap:0 24px;padding:24px 0;} }
</style>

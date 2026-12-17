import { createApp } from 'vue'
import './style.css'
import './assets/css/tokens.css'
import App from './App.vue'
import router from './router'
import './assets/css/fonts.css'
import { applyPalette } from './lib/palette.js'
import { applyMotionTime } from './lib/motionTime.js'
import { setDirect, directSetting } from '@allgomath/scenekit/scene/direct.js'

// 연출 설정(VITE_AI_DIRECT = off | on). 개발 서버에서는 주소의 ?direct= 가 우선한다
setDirect(directSetting(import.meta.env.VITE_AI_DIRECT, location.search, !!import.meta.env.DEV) === 'on')

applyPalette()
applyMotionTime()

const app = createApp(App)

app.use(router)

app.mount('#app')
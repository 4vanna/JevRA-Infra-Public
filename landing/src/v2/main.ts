import { createApp } from 'vue'
import './v2.css'
import V2App from './V2App.vue'
import { vReveal } from '../reveal'

// 새 랜딩 (/v2/). 체스 랜딩(/)과 따로 돌고, 등장 모션 규칙만 같이 씀
document.documentElement.classList.add('js')

// 색 조합 시안 미리보기: /v2/?palette=mono | light | skala (고르면 기본값으로 굳히고 지울 것)
const palette = new URLSearchParams(location.search).get('palette')
if (palette) document.documentElement.dataset.palette = palette

createApp(V2App).directive('reveal', vReveal).mount('#app')

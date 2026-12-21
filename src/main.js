import { createApp } from 'vue'
import App from './App.vue'
import './style.css'
import { isWin } from './links.js'

// Windows-only styles (own window buttons, no space for the Mac's traffic lights).
document.documentElement.classList.toggle('win', isWin)

createApp(App).mount('#app')

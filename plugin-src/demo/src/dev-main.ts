// demo 独立开发入口：先安装浏览器版 window.jt 模拟宿主，再挂载与正式插件相同的 App.vue。
// 仅用于 `npm run dev:demo`，不会被打进 marketplace 的插件包。
import { installDevHost } from './dev-mock'
import { createApp } from 'vue'
import '../../shared/base.css'
import './style.css'
import App from './App.vue'

installDevHost()
createApp(App).mount('#app')

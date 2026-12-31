import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

const root = resolve(fileURLToPath(new URL('.', import.meta.url)), 'plugin-src/demo')

/** demo 插件独立开发服务器：npm run dev:demo（不需要启动 Jimming Tools 主程序） */
export default defineConfig({
  root,
  plugins: [vue()],
  clearScreen: false,
  server: {
    port: 5199,
    strictPort: false,
    // 设置 JT_DEMO_OPEN=0 可禁止自动打开浏览器（CI / 自动化验证）
    open: process.env.JT_DEMO_OPEN === '0' ? false : '/dev.html'
  }
})

<script setup lang="ts">
// 最小插件开发示例：所有能力都来自 window.jt（经 shared/jt.ts 做类型封装）。
// 页面运行在沙箱里，没有 Node / require / process，请勿尝试直接访问文件系统或网络。
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { errorMessage, jt, type ThemeName } from '../../shared/jt'

const api = jt()
// context 是宿主在启动插件时注入的只读上下文：
// id / name / keyword / description / args（`demo 你好` 里的「你好」）/ permissions / theme
const ctx = api.plugin.context

const count = ref(0)
const message = ref(`你好，来自 ${ctx.name}`)
const theme = ref<ThemeName>(ctx.theme)
const toast = ref('')
let toastTimer: number | undefined
let offTheme: (() => void) | undefined

function showToast(text: string, duration = 1800): void {
  toast.value = text
  if (toastTimer) window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => {
    toast.value = ''
  }, duration)
}

async function loadState(): Promise<void> {
  // storage 按插件 id 隔离存储在 plugin-data/<id>/storage.json，重启应用后仍保留
  const savedCount = await api.storage.get('count')
  if (typeof savedCount === 'number') count.value = savedCount
  const savedMessage = await api.storage.get('message')
  if (typeof savedMessage === 'string' && savedMessage) message.value = savedMessage
  else if (ctx.args) message.value = ctx.args
}

async function increase(): Promise<void> {
  count.value += 1
  await api.storage.set('count', count.value)
  showToast('已保存计数到插件存储')
}

async function saveMessage(): Promise<void> {
  await api.storage.set('message', message.value)
  showToast('已保存问候语到插件存储')
}

async function copyMessage(): Promise<void> {
  try {
    // clipboard 需要在 manifest.json 的 permissions 中声明
    await api.clipboard.writeText(message.value)
    showToast('已复制到剪贴板')
  } catch (error) {
    showToast(`复制失败：${errorMessage(error)}`, 2600)
  }
}

async function notify(): Promise<void> {
  try {
    // notify 需要在 manifest.json 的 permissions 中声明
    await api.notify.show({ title: ctx.name, body: message.value })
    showToast('已发送系统通知')
  } catch (error) {
    showToast(`通知失败：${errorMessage(error)}`, 2600)
  }
}

async function reset(): Promise<void> {
  count.value = 0
  message.value = `你好，来自 ${ctx.name}`
  await api.storage.clear()
  showToast('已清空插件存储')
}

onMounted(() => {
  // 宿主切换深浅色主题时回调，样式变量已由 shared/base.css 自动适配
  offTheme = api.plugin.onThemeChange((next) => {
    theme.value = next
  })
  void loadState()
})

onBeforeUnmount(() => {
  offTheme?.()
  if (toastTimer) window.clearTimeout(toastTimer)
})
</script>

<template>
  <div class="demo-page">
    <section class="p-panel demo-card">
      <div class="demo-title-row">
        <h1 class="demo-title">{{ ctx.name }}</h1>
        <span class="demo-tag">{{ ctx.keyword }}</span>
        <span class="demo-tag">v{{ ctx.id }}</span>
      </div>
      <p class="p-muted demo-desc">{{ ctx.description || '最小可运行插件开发示例' }}</p>
      <div class="demo-meta p-mono">
        <span>id: {{ ctx.id }}</span>
        <span>args: {{ ctx.args || '（无）' }}</span>
        <span>theme: {{ theme }}</span>
      </div>
    </section>

    <section class="p-panel demo-card">
      <label class="demo-label" for="demo-message">问候语（storage 持久化）</label>
      <textarea
        id="demo-message"
        v-model="message"
        class="p-textarea demo-textarea"
        rows="3"
        placeholder="输入一句问候语…"
        data-demo-message
      ></textarea>
      <div class="demo-actions">
        <button type="button" class="p-btn p-btn-primary" data-demo-save @click="saveMessage">保存问候语</button>
        <button type="button" class="p-btn" data-demo-copy @click="copyMessage">复制到剪贴板</button>
        <button type="button" class="p-btn" data-demo-notify @click="notify">发送系统通知</button>
      </div>
    </section>

    <section class="p-panel demo-card demo-counter-card">
      <div>
        <div class="demo-label">点击次数（storage 持久化）</div>
        <div class="demo-count">
          已点击 <strong data-demo-count>{{ count }}</strong> 次
        </div>
      </div>
      <div class="demo-actions">
        <button type="button" class="p-btn p-btn-primary" data-demo-inc @click="increase">+1</button>
        <button type="button" class="p-btn p-btn-danger" data-demo-reset @click="reset">清空存储</button>
      </div>
    </section>

    <transition name="p-fade">
      <div v-if="toast" class="p-toast" role="status" data-plugin-toast>{{ toast }}</div>
    </transition>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import { errorMessage, jt } from '../../shared/jt'

const api = jt()
const count = ref(5)
const uppercase = ref(false)
const noHyphen = ref(false)
const list = ref<string[]>([])
const toast = ref('')
let toastTimer: number | undefined

function showToast(message: string, duration = 1600): void {
  toast.value = message
  if (toastTimer) window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => {
    toast.value = ''
  }, duration)
}

function formatUuid(raw: string): string {
  let value = raw
  if (noHyphen.value) value = value.replace(/-/g, '')
  if (uppercase.value) value = value.toUpperCase()
  return value
}

function generate(): void {
  const total = Math.min(50, Math.max(1, Math.trunc(Number(count.value) || 1)))
  count.value = total
  const next: string[] = []
  for (let i = 0; i < total; i += 1) {
    const raw =
      typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
            const r = (Math.random() * 16) | 0
            const v = c === 'x' ? r : (r & 0x3) | 0x8
            return v.toString(16)
          })
    next.push(formatUuid(raw))
  }
  list.value = next
}

async function copyOne(index: number): Promise<void> {
  const value = list.value[index]
  if (!value) return
  try {
    await api.clipboard.writeText(value)
    showToast('已复制 UUID')
  } catch (error) {
    showToast(`复制失败：${errorMessage(error)}`, 2400)
  }
}

async function copyAll(): Promise<void> {
  if (!list.value.length) return
  try {
    await api.clipboard.writeText(list.value.join('\n'))
    showToast(`已复制全部 ${list.value.length} 个 UUID`)
  } catch (error) {
    showToast(`复制失败：${errorMessage(error)}`, 2400)
  }
}

function toggleOption(flag: { value: boolean }): void {
  flag.value = !flag.value
  generate()
}

onBeforeUnmount(() => {
  if (toastTimer) window.clearTimeout(toastTimer)
})

generate()
</script>

<template>
  <div class="uuid-page">
    <section class="p-panel uuid-card">
      <div class="uuid-row">
        <label class="p-muted">数量</label>
        <div class="p-tabs" role="radiogroup" aria-label="生成数量">
          <button
            v-for="n in [1, 5, 10]"
            :key="n"
            type="button"
            class="p-tab"
            :class="{ active: count === n }"
            :data-uuid-count="n"
            @click="((count = n), generate())"
          >
            {{ n }} 个
          </button>
        </div>
        <span class="uuid-spacer"></span>
        <button type="button" class="p-btn p-btn-sm" :class="{ 'is-on': uppercase }" data-uuid-upper @click="toggleOption(uppercase)">
          大写
        </button>
        <button type="button" class="p-btn p-btn-sm" :class="{ 'is-on': noHyphen }" data-uuid-nohyphen @click="toggleOption(noHyphen)">
          去掉连字符
        </button>
      </div>
      <div class="uuid-actions">
        <button type="button" class="p-btn p-btn-primary" data-uuid-generate @click="generate">重新生成</button>
        <button type="button" class="p-btn" data-uuid-copy-all @click="copyAll">复制全部</button>
      </div>
    </section>

    <section class="p-panel uuid-card uuid-list-card">
      <div class="uuid-list">
        <div v-for="(item, index) in list" :key="index" class="uuid-item" :data-uuid-item="index">
          <span class="p-mono uuid-value">{{ item }}</span>
          <button type="button" class="p-btn p-btn-sm" :data-uuid-copy="index" @click="copyOne(index)">复制</button>
        </div>
      </div>
    </section>

    <transition name="p-fade">
      <div v-if="toast" class="p-toast" role="status" data-plugin-toast>{{ toast }}</div>
    </transition>
  </div>
</template>

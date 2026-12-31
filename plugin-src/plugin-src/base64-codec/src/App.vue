<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { errorMessage, jt } from '../../shared/jt'

const api = jt()
const input = ref(api.plugin.context.args || '')
const output = ref('')
const errorMsg = ref('')
const toast = ref('')
let toastTimer: number | undefined

const inputLabel = computed(() => '原文 / Base64')

function showToast(message: string, duration = 1600): void {
  toast.value = message
  if (toastTimer) window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => {
    toast.value = ''
  }, duration)
}

function encode(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let binary = ''
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte)
  })
  return btoa(binary)
}

function decode(base64: string): string {
  const clean = base64.replace(/\s+/g, '')
  if (!clean) throw new Error('内容为空')
  if (!/^[A-Za-z0-9+/_-]*={0,2}$/.test(clean)) throw new Error('不是合法的 Base64 内容')
  const normalized = clean.replace(/-/g, '+').replace(/_/g, '/')
  const binary = atob(normalized)
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0))
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
}

function doEncode(): void {
  errorMsg.value = ''
  if (!input.value) {
    output.value = ''
    return
  }
  try {
    output.value = encode(input.value)
  } catch (error) {
    output.value = ''
    errorMsg.value = `编码失败：${errorMessage(error)}`
  }
}

function doDecode(): void {
  errorMsg.value = ''
  try {
    output.value = decode(input.value)
  } catch (error) {
    output.value = ''
    errorMsg.value = `解码失败：${errorMessage(error)}`
  }
}

function swap(): void {
  errorMsg.value = ''
  if (!output.value) return
  const next = output.value
  output.value = input.value
  input.value = next
}

async function copyOutput(): Promise<void> {
  if (!output.value) return
  try {
    await api.clipboard.writeText(output.value)
    showToast('已复制结果')
  } catch (error) {
    showToast(`复制失败：${errorMessage(error)}`, 2400)
  }
}

async function pasteInput(): Promise<void> {
  try {
    const text = await api.clipboard.readText()
    if (!text) {
      showToast('剪贴板里没有文本', 1800)
      return
    }
    input.value = text
    errorMsg.value = ''
    showToast('已粘贴剪贴板文本')
  } catch (error) {
    showToast(`读取剪贴板失败：${errorMessage(error)}`, 2400)
  }
}

async function copyInput(): Promise<void> {
  if (!input.value) return
  try {
    await api.clipboard.writeText(input.value)
    showToast('已复制输入内容')
  } catch (error) {
    showToast(`复制失败：${errorMessage(error)}`, 2400)
  }
}

onBeforeUnmount(() => {
  if (toastTimer) window.clearTimeout(toastTimer)
})
</script>

<template>
  <div class="b64-page">
    <section class="p-panel b64-card">
      <div class="b64-head">
        <span class="b64-label">{{ inputLabel }}</span>
        <div class="b64-actions">
          <button type="button" class="p-btn p-btn-sm" data-b64-paste @click="pasteInput">粘贴</button>
          <button type="button" class="p-btn p-btn-sm" data-b64-copy-input @click="copyInput">复制输入</button>
        </div>
      </div>
      <textarea
        v-model="input"
        class="p-textarea b64-text"
        placeholder="输入原文或 Base64 文本…"
        spellcheck="false"
        data-b64-input
      ></textarea>
      <div class="b64-buttons">
        <button type="button" class="p-btn p-btn-primary" data-b64-encode @click="doEncode">编码 →</button>
        <button type="button" class="p-btn" data-b64-decode @click="doDecode">解码 →</button>
        <span class="b64-spacer"></span>
        <button type="button" class="p-btn" :disabled="!output" data-b64-swap @click="swap">交换</button>
      </div>
      <div v-if="errorMsg" class="b64-error" role="alert" data-b64-error>{{ errorMsg }}</div>
    </section>

    <section class="p-panel b64-card">
      <div class="b64-head">
        <span class="b64-label">结果</span>
        <div class="b64-actions">
          <button type="button" class="p-btn p-btn-sm" :disabled="!output" data-b64-copy-output @click="copyOutput">复制结果</button>
        </div>
      </div>
      <textarea
        v-model="output"
        class="p-textarea b64-text"
        placeholder="转换结果会显示在这里"
        spellcheck="false"
        data-b64-output
      ></textarea>
    </section>

    <transition name="p-fade">
      <div v-if="toast" class="p-toast" role="status" data-plugin-toast>{{ toast }}</div>
    </transition>
  </div>
</template>

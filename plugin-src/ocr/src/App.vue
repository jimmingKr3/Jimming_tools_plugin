<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { errorMessage, jt, type JtOcrResult } from '../../shared/jt'

type Status = 'idle' | 'capturing' | 'recognizing' | 'done' | 'empty' | 'error'

const api = jt()
const status = ref<Status>('idle')
const text = ref('')
const sourceLabel = ref('')
const errorMsg = ref('')
const toast = ref('')
const captureBtnRef = ref<HTMLButtonElement | null>(null)
let toastTimer: number | undefined
let runSeq = 0

const busy = computed(() => status.value === 'capturing' || status.value === 'recognizing')
const statusText = computed(() => (status.value === 'capturing' ? '等待框选屏幕区域…' : '正在识别文字…'))

function showToast(message: string, duration = 1800): void {
  toast.value = message
  if (toastTimer) window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => {
    toast.value = ''
  }, duration)
}

async function recognize(dataUrl: string, source: string): Promise<void> {
  const seq = ++runSeq
  sourceLabel.value = source
  errorMsg.value = ''
  text.value = ''
  status.value = 'recognizing'
  try {
    const result: JtOcrResult = await api.ocr.recognize(dataUrl)
    if (seq !== runSeq) return
    const content = result.text ?? ''
    if (!content.trim()) {
      status.value = 'empty'
      return
    }
    text.value = content
    status.value = 'done'
  } catch (error) {
    if (seq !== runSeq) return
    status.value = 'error'
    errorMsg.value = errorMessage(error) || '识别失败，请重试'
  }
}

async function captureAndRecognize(): Promise<void> {
  if (busy.value) return
  const seq = ++runSeq
  errorMsg.value = ''
  status.value = 'capturing'
  try {
    const dataUrl = await api.capture.region()
    if (seq !== runSeq) return
    if (!dataUrl) {
      status.value = 'idle'
      sourceLabel.value = ''
      return
    }
    await recognize(dataUrl, '框选截图')
  } catch (error) {
    if (seq !== runSeq) return
    status.value = 'error'
    errorMsg.value = errorMessage(error) || '截图失败，请重试'
  }
}

async function recognizeFromClipboard(): Promise<void> {
  if (busy.value) return
  try {
    const dataUrl = await api.clipboard.readImage()
    if (!dataUrl) {
      showToast('剪贴板里没有图片', 2000)
      return
    }
    await recognize(dataUrl, '剪贴板图片')
  } catch (error) {
    status.value = 'error'
    errorMsg.value = `读取剪贴板失败：${errorMessage(error)}`
  }
}

async function copyText(): Promise<void> {
  if (!text.value.trim()) return
  try {
    await api.clipboard.writeText(text.value)
    showToast('已复制识别结果')
  } catch (error) {
    showToast(`复制失败：${errorMessage(error)}`, 2400)
  }
}

function reset(): void {
  runSeq += 1
  status.value = 'idle'
  text.value = ''
  sourceLabel.value = ''
  errorMsg.value = ''
  void nextTick(() => captureBtnRef.value?.focus())
}

function onWindowPaste(event: ClipboardEvent): void {
  if (busy.value) return
  event.preventDefault()
  void recognizeFromClipboard()
}

function onWindowKeydown(event: KeyboardEvent): void {
  if (event.ctrlKey && event.key === 'Enter' && text.value.trim()) {
    event.preventDefault()
    void copyText()
  }
}

onMounted(() => {
  window.addEventListener('paste', onWindowPaste)
  window.addEventListener('keydown', onWindowKeydown)
  void nextTick(() => captureBtnRef.value?.focus())
})

onBeforeUnmount(() => {
  window.removeEventListener('paste', onWindowPaste)
  window.removeEventListener('keydown', onWindowKeydown)
  if (toastTimer) window.clearTimeout(toastTimer)
})
</script>

<template>
  <div class="ocr-page">
    <header class="ocr-head">
      <div>
        <div class="ocr-title">截图识字</div>
        <div class="ocr-hint p-muted">本地离线识别中英文印刷体，截图不落盘、不上传</div>
      </div>
      <span class="ocr-head-tip p-muted">Ctrl+V 粘贴图片 · Ctrl+Enter 复制结果</span>
    </header>

    <div class="ocr-actions">
      <button
        ref="captureBtnRef"
        type="button"
        class="p-btn p-btn-primary"
        data-ocr-capture
        :disabled="busy"
        @click="captureAndRecognize"
      >
        {{ status === 'capturing' ? '正在框选…' : status === 'done' || status === 'empty' ? '重新框选截图' : '框选截图识别' }}
      </button>
      <button type="button" class="p-btn" data-ocr-clipboard :disabled="busy" @click="recognizeFromClipboard">
        粘贴剪贴板图片
      </button>
      <button v-if="status !== 'idle'" type="button" class="p-btn p-btn-sm" data-ocr-reset :disabled="busy" @click="reset">
        清空
      </button>
    </div>

    <section class="ocr-body" :data-ocr-state="status">
      <div v-if="status === 'idle'" class="ocr-state p-muted">
        <div class="ocr-state-title">点击「框选截图识别」开始</div>
        <div>拖拽选择屏幕上的文字区域，按 Esc 或右键取消</div>
      </div>
      <div v-else-if="busy" class="ocr-state">
        <span class="spinner" aria-hidden="true"></span>
        <span>{{ statusText }}</span>
      </div>
      <div v-else-if="status === 'empty'" class="ocr-state is-warn" data-ocr-empty>
        <div class="ocr-state-title">未识别到文字</div>
        <div class="p-muted">可以换一块更清晰、完整的区域重新截图</div>
      </div>
      <div v-else-if="status === 'error'" class="ocr-state is-error" data-ocr-error>
        <div class="ocr-state-title">识别失败</div>
        <div>{{ errorMsg }}</div>
        <button type="button" class="p-btn p-btn-sm" @click="captureAndRecognize">重试</button>
      </div>
      <template v-else>
        <div class="ocr-result-head">
          <span class="p-muted">识别结果 · {{ sourceLabel }}</span>
          <span class="p-muted">{{ text.length }} 字符</span>
        </div>
        <textarea
          v-model="text"
          class="p-textarea ocr-text"
          spellcheck="false"
          placeholder="识别结果可直接编辑"
          data-ocr-text
        ></textarea>
        <div class="ocr-result-foot">
          <span class="p-muted">可直接修改文本后复制</span>
          <button type="button" class="p-btn p-btn-primary" data-ocr-copy :disabled="!text.trim()" @click="copyText">
            复制结果
          </button>
        </div>
      </template>
    </section>

    <transition name="p-fade">
      <div v-if="toast" class="p-toast" role="status" data-plugin-toast>{{ toast }}</div>
    </transition>
  </div>
</template>

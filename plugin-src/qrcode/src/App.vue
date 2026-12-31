<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import QRCode from 'qrcode'
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url'
import { errorMessage, jt } from '../../shared/jt'

type TabName = 'generate' | 'recognize'
type EcLevel = 'M' | 'Q' | 'H'
type RecogStatus = 'idle' | 'decoding' | 'done' | 'none' | 'error'

const api = jt()
const tab = ref<TabName>('generate')

// ---- 生成 ----
const genText = ref(api.plugin.context.args || '')
const ecLevel = ref<EcLevel>('M')
const genError = ref('')
const tooLong = ref(false)
const canvasRef = ref<HTMLCanvasElement | null>(null)
const hasQr = ref(false)
let renderSeq = 0

// ---- 识别 ----
const status = ref<RecogStatus>('idle')
const errorMsg = ref('')
const sourceLabel = ref('')
const sourceImage = ref('')
const results = ref<{ text: string }[]>([])
const dropActive = ref(false)
const recognizing = computed(() => status.value === 'decoding')

const toast = ref('')
let toastTimer: number | undefined
function showToast(message: string, duration = 1800): void {
  toast.value = message
  if (toastTimer) window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => {
    toast.value = ''
  }, duration)
}

function isHttpUrl(text: string): boolean {
  return /^https?:\/\/\S+$/i.test(text.trim())
}

// ---- 生成二维码 ----
async function renderQr(): Promise<void> {
  const seq = ++renderSeq
  const text = genText.value
  const canvas = canvasRef.value
  genError.value = ''
  tooLong.value = false
  if (!canvas) return
  if (!text.trim()) {
    hasQr.value = false
    const ctx = canvas.getContext('2d')
    if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height)
    return
  }
  try {
    // 先用 create 做容量预检，超过所选纠错级别容量时给出明确提示
    QRCode.create(text, { errorCorrectionLevel: ecLevel.value })
    await QRCode.toCanvas(canvas, text, {
      errorCorrectionLevel: ecLevel.value,
      width: 520,
      margin: 2,
      color: { dark: '#000000ff', light: '#ffffffff' }
    })
    if (seq !== renderSeq) return
    hasQr.value = true
  } catch (error) {
    if (seq !== renderSeq) return
    hasQr.value = false
    const message = errorMessage(error)
    if (/too big|too large|overflow|code length/i.test(message)) {
      tooLong.value = true
      genError.value = `内容过长（超过纠错级别 ${ecLevel.value} 的容量），请缩短内容或降低纠错级别`
    } else {
      genError.value = `生成失败：${message}`
    }
  }
}

function chooseEcLevel(level: EcLevel): void {
  if (ecLevel.value === level) return
  ecLevel.value = level
  void api.storage.set('ecLevel', level).catch(() => undefined)
}

async function copyImage(): Promise<void> {
  const canvas = canvasRef.value
  if (!canvas || !hasQr.value) return
  try {
    const dataUrl = canvas.toDataURL('image/png')
    await api.clipboard.writeImage(dataUrl)
    showToast('二维码图片已复制到剪贴板')
  } catch (error) {
    showToast(`复制失败：${errorMessage(error)}`, 2600)
  }
}

async function savePng(): Promise<void> {
  const canvas = canvasRef.value
  if (!canvas || !hasQr.value) return
  try {
    const dataUrl = canvas.toDataURL('image/png')
    const result = await api.dialog.saveFile({
      dataBase64: dataUrl.slice(dataUrl.indexOf(',') + 1),
      defaultName: 'qrcode.png',
      filters: [{ name: 'PNG 图片', extensions: ['png'] }]
    })
    if (result.canceled) return
    showToast(`已保存：${result.path ?? ''}`, 2200)
  } catch (error) {
    showToast(`保存失败：${errorMessage(error)}`, 2600)
  }
}

// ---- 识别二维码（Web Worker + zxing-wasm） ----
const wasmAbsoluteUrl = new URL(wasmUrl, document.baseURI).href
let worker: Worker | null = null
let decodeSeq = 0
let workerSeq = 0
const pending = new Map<number, { resolve: (value: { texts?: string[]; error?: string }) => void; timer: number }>()

function ensureWorker(): Worker {
  if (worker) return worker
  worker = new Worker(new URL('./decode.worker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = (event: MessageEvent<{ id: number; ok: boolean; texts?: string[]; error?: string }>) => {
    const data = event.data
    const entry = pending.get(data.id)
    if (!entry) return
    window.clearTimeout(entry.timer)
    pending.delete(data.id)
    entry.resolve(data.ok ? { texts: data.texts ?? [] } : { error: data.error ?? '解码失败' })
  }
  worker.onerror = (event) => {
    const message = event.message || '解码线程异常'
    for (const [id, entry] of pending) {
      window.clearTimeout(entry.timer)
      entry.resolve({ error: message })
      pending.delete(id)
    }
  }
  return worker
}

function runWorker(bytes: Uint8Array): Promise<{ texts?: string[]; error?: string }> {
  const w = ensureWorker()
  const id = ++workerSeq
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => {
      if (pending.delete(id)) resolve({ error: '识别超时，请压缩图片后重试' })
    }, 10000)
    pending.set(id, { resolve, timer })
    w.postMessage({ id, bytes, wasmUrl: wasmAbsoluteUrl })
  })
}

async function prepareImageBytes(dataUrl: string): Promise<Uint8Array> {
  const image = new Image()
  image.src = dataUrl
  await image.decode()
  const maxSide = 2000
  const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight))
  const width = Math.max(1, Math.round(image.naturalWidth * scale))
  const height = Math.max(1, Math.round(image.naturalHeight * scale))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法创建画布')
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, width, height)
  ctx.drawImage(image, 0, 0, width, height)
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((value) => (value ? resolve(value) : reject(new Error('图片转换失败'))), 'image/png')
  })
  return new Uint8Array(await blob.arrayBuffer())
}

async function decodeImage(dataUrl: string, source: string): Promise<void> {
  const seq = ++decodeSeq
  sourceLabel.value = source
  sourceImage.value = dataUrl
  status.value = 'decoding'
  errorMsg.value = ''
  results.value = []
  try {
    const bytes = await prepareImageBytes(dataUrl)
    if (seq !== decodeSeq) return
    const reply = await runWorker(bytes)
    if (seq !== decodeSeq) return
    if (reply.error) {
      status.value = 'error'
      errorMsg.value = `识别失败：${reply.error}`
      return
    }
    const texts = reply.texts ?? []
    if (texts.length === 0) {
      status.value = 'none'
      return
    }
    results.value = texts.map((text) => ({ text }))
    status.value = 'done'
  } catch (error) {
    if (seq !== decodeSeq) return
    status.value = 'error'
    errorMsg.value = `图片读取失败：${errorMessage(error)}`
  }
}

async function recognizeFromClipboard(): Promise<void> {
  try {
    const dataUrl = await api.clipboard.readImage()
    if (!dataUrl) {
      showToast('剪贴板里没有图片', 2000)
      return
    }
    await decodeImage(dataUrl, '剪贴板图片')
  } catch (error) {
    status.value = 'error'
    errorMsg.value = `读取剪贴板失败：${errorMessage(error)}`
  }
}

async function captureAndRecognize(): Promise<void> {
  try {
    const dataUrl = await api.capture.region()
    if (!dataUrl) return
    await decodeImage(dataUrl, '框选截图')
  } catch (error) {
    status.value = 'error'
    errorMsg.value = `截图失败：${errorMessage(error)}`
  }
}

async function chooseImage(): Promise<void> {
  try {
    const result = await api.dialog.openFile({
      title: '选择二维码图片',
      encoding: 'base64',
      filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif'] }]
    })
    if (result.canceled || !result.content) return
    const mime = result.mime && result.mime.startsWith('image/') ? result.mime : 'image/png'
    await decodeImage(`data:${mime};base64,${result.content}`, result.name ?? '图片文件')
  } catch (error) {
    status.value = 'error'
    errorMsg.value = `选择图片失败：${errorMessage(error)}`
  }
}

function onDragOver(event: DragEvent): void {
  event.preventDefault()
  dropActive.value = true
}

function onDragLeave(): void {
  dropActive.value = false
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result ?? ''))
    reader.onerror = () => reject(new Error('读取文件失败'))
    reader.readAsDataURL(file)
  })
}

async function onDrop(event: DragEvent): Promise<void> {
  event.preventDefault()
  dropActive.value = false
  const file = event.dataTransfer?.files?.[0]
  if (!file) return
  if (file.type && !file.type.startsWith('image/')) {
    status.value = 'error'
    errorMsg.value = '只能拖入图片文件'
    return
  }
  try {
    const dataUrl = await readFileAsDataUrl(file)
    await decodeImage(dataUrl, file.name)
  } catch (error) {
    status.value = 'error'
    errorMsg.value = `读取拖入图片失败：${errorMessage(error)}`
  }
}

async function copyResult(index: number): Promise<void> {
  const item = results.value[index]
  if (!item) return
  try {
    await api.clipboard.writeText(item.text)
    showToast('已复制识别结果')
  } catch (error) {
    showToast(`复制失败：${errorMessage(error)}`, 2400)
  }
}

async function openResult(index: number): Promise<void> {
  const item = results.value[index]
  if (!item || !isHttpUrl(item.text)) return
  try {
    await api.openExternal(item.text.trim())
  } catch (error) {
    showToast(`打开链接失败：${errorMessage(error)}`, 2400)
  }
}

function clearResults(): void {
  decodeSeq += 1
  results.value = []
  status.value = 'idle'
  errorMsg.value = ''
  sourceLabel.value = ''
  sourceImage.value = ''
}

function onWindowPaste(event: ClipboardEvent): void {
  if (tab.value !== 'recognize') return
  event.preventDefault()
  void recognizeFromClipboard()
}

let ecLoaded = false
onMounted(async () => {
  window.addEventListener('paste', onWindowPaste)
  const saved = await api.storage.get('ecLevel').catch(() => null)
  if (saved === 'M' || saved === 'Q' || saved === 'H') ecLevel.value = saved
  ecLoaded = true
  await nextTick()
  void renderQr()
})

onBeforeUnmount(() => {
  window.removeEventListener('paste', onWindowPaste)
  if (worker) worker.terminate()
  if (toastTimer) window.clearTimeout(toastTimer)
  for (const entry of pending.values()) window.clearTimeout(entry.timer)
  pending.clear()
})

watch([genText, ecLevel], () => {
  if (ecLoaded) void renderQr()
})
</script>

<template>
  <div class="qr-page">
    <header class="qr-head">
      <div class="p-tabs" role="tablist">
        <button
          type="button"
          class="p-tab"
          :class="{ active: tab === 'generate' }"
          data-tab="generate"
          @click="tab = 'generate'"
        >
          生成
        </button>
        <button
          type="button"
          class="p-tab"
          :class="{ active: tab === 'recognize' }"
          data-tab="recognize"
          @click="tab = 'recognize'"
        >
          识别
        </button>
      </div>
      <span class="qr-head-tip p-muted">
        {{ tab === 'generate' ? '输入内容实时出码，可复制图片或保存 PNG' : '支持剪贴板粘贴、选择图片、拖入图片识别' }}
      </span>
    </header>

    <!-- 生成 -->
    <section v-if="tab === 'generate'" class="gen-layout">
      <div class="gen-left">
        <label class="field-label" for="qr-input">内容</label>
        <textarea
          id="qr-input"
          v-model="genText"
          class="p-textarea gen-input"
          placeholder="输入要生成二维码的文本或链接，例如 https://example.com"
          spellcheck="false"
          data-gen-input
        ></textarea>
        <div class="gen-meta">
          <span class="p-muted">{{ genText.length }} 字符</span>
          <div class="ec-row">
            <span class="p-muted">纠错级别</span>
            <div class="p-tabs ec-tabs" role="radiogroup" aria-label="纠错级别">
              <button
                v-for="level in (['M', 'Q', 'H'] as EcLevel[])"
                :key="level"
                type="button"
                class="p-tab"
                :class="{ active: ecLevel === level }"
                role="radio"
                :aria-checked="ecLevel === level"
                :data-ec="level"
                @click="chooseEcLevel(level)"
              >
                {{ level }}
              </button>
            </div>
          </div>
        </div>
        <div v-if="genError" class="gen-error" :class="{ 'is-too-long': tooLong }" role="alert" data-gen-error>
          {{ genError }}
        </div>
        <div v-else class="gen-hint p-muted">
          纠错级别 M 适合大多数场景；H 容错更高但可容纳的内容更少。
        </div>
      </div>

      <div class="gen-right">
        <div class="qr-preview" :class="{ empty: !hasQr }" data-qr-preview>
          <canvas ref="canvasRef" class="qr-canvas" :class="{ hidden: !hasQr }" width="520" height="520"></canvas>
          <div v-if="!hasQr && !genError" class="qr-placeholder">
            <span class="qr-placeholder-icon">▦</span>
            <span>输入内容后在这里显示二维码</span>
          </div>
          <div v-else-if="!hasQr && genError" class="qr-placeholder is-error">
            <span class="qr-placeholder-icon">!</span>
            <span>{{ tooLong ? '内容超出容量' : '无法生成二维码' }}</span>
          </div>
        </div>
        <div class="gen-actions">
          <button type="button" class="p-btn p-btn-primary" :disabled="!hasQr" data-copy-image @click="copyImage">
            复制图片
          </button>
          <button type="button" class="p-btn" :disabled="!hasQr" data-save-png @click="savePng">保存 PNG</button>
        </div>
      </div>
    </section>

    <!-- 识别 -->
    <section v-else class="rec-panel">
      <div
        class="rec-drop"
        :class="{ active: dropActive, decoding: recognizing }"
        data-rec-drop
        @dragover="onDragOver"
        @dragleave="onDragLeave"
        @drop="onDrop"
      >
        <div class="rec-drop-actions">
          <button type="button" class="p-btn p-btn-primary" data-rec-file @click="chooseImage">选择图片…</button>
          <button type="button" class="p-btn" data-rec-capture @click="captureAndRecognize">截图识别</button>
        </div>
        <!-- 主程序「图片识别打开插件」会按 data-rec-clipboard 自动触发识别，保留隐藏钩子 -->
        <button
          type="button"
          class="rec-clipboard-hook"
          data-rec-clipboard
          aria-hidden="true"
          tabindex="-1"
          @click="recognizeFromClipboard"
        ></button>
        <div class="rec-drop-hint p-muted">
          在本页按 Ctrl+V 粘贴图片，或把图片拖到这里；图片只在内存中处理，不落盘、不上传
        </div>
      </div>

      <div v-if="sourceImage" class="rec-preview" data-rec-preview>
        <div class="rec-preview-head p-muted">
          <span>识别图片 · {{ sourceLabel }}</span>
        </div>
        <img class="rec-preview-img" :src="sourceImage" :alt="`识别图片：${sourceLabel}`" />
      </div>

      <div v-if="status === 'decoding'" class="rec-state" data-rec-state="decoding">
        <span class="spinner" aria-hidden="true"></span>
        <span>正在识别{{ sourceLabel }}…</span>
      </div>
      <div v-else-if="status === 'none'" class="rec-state is-warn" data-rec-state="none">
        <span>未识别到二维码（{{ sourceLabel }}）</span>
        <span class="p-muted">可以换一张更清晰、完整的图片再试</span>
      </div>
      <div v-else-if="status === 'error'" class="rec-state is-error" data-rec-state="error">
        <span>{{ errorMsg }}</span>
      </div>
      <template v-else-if="status === 'done'">
        <div class="rec-result-head">
          <span class="p-muted">识别结果 · {{ sourceLabel }}（{{ results.length }} 个）</span>
          <button type="button" class="p-btn p-btn-sm" data-rec-clear @click="clearResults">清空</button>
        </div>
        <div class="rec-results">
          <div v-for="(item, index) in results" :key="index" class="rec-card" :data-rec-result="index">
            <textarea
              v-model="item.text"
              class="p-textarea rec-text"
              rows="3"
              spellcheck="false"
              aria-label="识别出的文本"
            ></textarea>
            <div class="rec-card-actions">
              <button type="button" class="p-btn p-btn-sm" :data-rec-copy="index" @click="copyResult(index)">
                复制文本
              </button>
              <button
                v-if="isHttpUrl(item.text)"
                type="button"
                class="p-btn p-btn-sm p-btn-primary"
                :data-rec-open="index"
                @click="openResult(index)"
              >
                打开链接
              </button>
            </div>
          </div>
        </div>
      </template>
      <div v-else class="rec-state p-muted" data-rec-state="idle">
        还没有识别结果
      </div>
    </section>

    <transition name="p-fade">
      <div v-if="toast" class="p-toast" role="status" data-plugin-toast>{{ toast }}</div>
    </transition>
  </div>
</template>

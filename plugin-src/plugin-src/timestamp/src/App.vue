<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { errorMessage, jt } from '../../shared/jt'

const api = jt()
const WEEKDAYS = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六']

function pad(value: number, length = 2): string {
  return String(value).padStart(length, '0')
}

function formatLocal(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

function formatUtc(date: Date): string {
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())} UTC`
}

function formatRelative(ms: number, nowMs: number): string {
  const diff = ms - nowMs
  const abs = Math.abs(diff)
  const suffix = diff >= 0 ? '后' : '前'
  if (abs < 1000) return '刚刚'
  if (abs < 60_000) return `${Math.round(abs / 1000)} 秒${suffix}`
  if (abs < 3_600_000) return `${Math.round(abs / 60_000)} 分钟${suffix}`
  if (abs < 86_400_000) return `${Math.round(abs / 3_600_000)} 小时${suffix}`
  if (abs < 86_400_000 * 30) return `${Math.round(abs / 86_400_000)} 天${suffix}`
  if (abs < 86_400_000 * 365) return `${Math.round(abs / (86_400_000 * 30))} 个月${suffix}`
  return `${(abs / (86_400_000 * 365)).toFixed(1)} 年${suffix}`
}

type ParsedInput =
  | { kind: 'empty' }
  | { kind: 'timestamp'; ms: number; unit: string }
  | { kind: 'date' }
  | { kind: 'invalid'; message: string }

function parseInput(raw: string): ParsedInput {
  const text = raw.trim()
  if (!text) return { kind: 'empty' }

  const numeric = /^[+-]?\d+(\.\d+)?$/.test(text)
  if (numeric) {
    const value = Number(text)
    if (!Number.isFinite(value)) return { kind: 'invalid', message: '无法解析的数字' }
    if (text.includes('.')) {
      return { kind: 'timestamp', ms: value * 1000, unit: '秒（含小数）' }
    }
    const digits = text.replace(/^[+-]/, '').length
    if (digits === 10) return { kind: 'timestamp', ms: value * 1000, unit: '秒' }
    if (digits === 13) return { kind: 'timestamp', ms: value, unit: '毫秒' }
    if (digits === 16) return { kind: 'timestamp', ms: value / 1000, unit: '微秒' }
    if (digits === 19) return { kind: 'timestamp', ms: value / 1_000_000, unit: '纳秒' }
    return { kind: 'invalid', message: '时间戳位数应为 10（秒）、13（毫秒）、16（微秒）或 19（纳秒）' }
  }

  const normalized = text.replace(/\//g, '-')
  const parsed = new Date(normalized)
  if (Number.isNaN(parsed.getTime())) {
    return { kind: 'invalid', message: '无法识别为时间戳或日期时间，可输入 1700000000 或 2023-11-15 06:13:20' }
  }
  const year = parsed.getFullYear()
  if (year < 1970 || year > 2200) {
    return { kind: 'invalid', message: `日期超出范围：${year} 年` }
  }
  return { kind: 'date' }
}

const rawInput = ref(api.plugin.context.args || '')
const now = ref(Date.now())
let tickTimer: number | undefined

const parsed = computed(() => parseInput(rawInput.value))
const parsedDate = computed<Date | null>(() => {
  const value = parsed.value
  if (value.kind === 'timestamp') return new Date(value.ms)
  if (value.kind === 'date') return new Date(rawInput.value.trim().replace(/\//g, '-'))
  return null
})
const parsedInfo = computed(() => {
  const value = parsed.value
  if (value.kind === 'timestamp') return { unit: value.unit, seconds: Math.floor(value.ms / 1000), milliseconds: Math.round(value.ms) }
  return null
})

// 反向：日期时间 → 时间戳
const dateInput = ref(formatLocal(new Date(now.value)).replace(' ', 'T'))
const dateInputDate = computed<Date | null>(() => {
  const text = dateInput.value.trim()
  if (!text) return null
  const date = new Date(text)
  return Number.isNaN(date.getTime()) ? null : date
})

const toast = ref('')
let toastTimer: number | undefined
function showToast(message: string, duration = 1600): void {
  toast.value = message
  if (toastTimer) window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => {
    toast.value = ''
  }, duration)
}

async function copyText(text: string, label: string): Promise<void> {
  try {
    await api.clipboard.writeText(text)
    showToast(`已复制${label}：${text}`, 2000)
  } catch (error) {
    showToast(`复制失败：${errorMessage(error)}`, 2400)
  }
}

function fillNow(): void {
  rawInput.value = String(Math.floor(now.value / 1000))
}

function useNowForDate(): void {
  dateInput.value = formatLocal(new Date()).replace(' ', 'T')
}

onMounted(() => {
  tickTimer = window.setInterval(() => {
    now.value = Date.now()
  }, 1000)
})

onBeforeUnmount(() => {
  if (tickTimer) window.clearInterval(tickTimer)
  if (toastTimer) window.clearTimeout(toastTimer)
})
</script>

<template>
  <div class="ts-page">
    <section class="p-panel ts-now">
      <div class="ts-now-main">
        <div class="ts-label p-muted">当前时间</div>
        <div class="ts-now-value p-mono" data-now-local>{{ formatLocal(new Date(now)) }}</div>
        <div class="ts-now-sub p-muted">{{ formatUtc(new Date(now)) }} · {{ WEEKDAYS[new Date(now).getDay()] }}</div>
      </div>
      <div class="ts-now-actions">
        <button type="button" class="p-btn p-btn-sm" data-copy-now-sec @click="copyText(String(Math.floor(now / 1000)), '秒级时间戳')">
          复制秒级 {{ Math.floor(now / 1000) }}
        </button>
        <button type="button" class="p-btn p-btn-sm" data-copy-now-ms @click="copyText(String(now), '毫秒时间戳')">
          复制毫秒 {{ now }}
        </button>
      </div>
    </section>

    <section class="p-panel ts-card">
      <div class="ts-card-head">
        <div>
          <div class="ts-title">时间戳 / 日期 → 日期</div>
          <div class="ts-desc p-muted">自动识别 10 位秒、13 位毫秒、16 位微秒、19 位纳秒，或日期时间字符串</div>
        </div>
        <button type="button" class="p-btn p-btn-sm" data-fill-now @click="fillNow">填入当前时间戳</button>
      </div>
      <input
        v-model="rawInput"
        class="p-input ts-input p-mono"
        type="text"
        placeholder="例如 1700000000 或 2023-11-15 06:13:20"
        spellcheck="false"
        autocomplete="off"
        data-ts-input
      />

      <div v-if="parsed.kind === 'invalid'" class="ts-error" role="alert" data-ts-error>{{ parsed.message }}</div>
      <div v-else-if="parsed.kind === 'empty'" class="ts-empty p-muted">在上方输入时间戳或日期时间开始转换</div>
      <div v-else-if="parsedDate" class="ts-result" data-ts-result>
        <div class="ts-row">
          <span class="ts-row-label p-muted">识别为</span>
          <span class="ts-row-value">{{ parsed.kind === 'timestamp' ? `时间戳（${parsedInfo?.unit}）` : '日期时间字符串' }}</span>
        </div>
        <div class="ts-row">
          <span class="ts-row-label p-muted">本地时间</span>
          <span class="ts-row-value p-mono" data-ts-local>{{ formatLocal(parsedDate) }}</span>
          <button type="button" class="p-btn p-btn-sm" data-ts-copy-local @click="copyText(formatLocal(parsedDate), '本地时间')">复制</button>
        </div>
        <div class="ts-row">
          <span class="ts-row-label p-muted">UTC 时间</span>
          <span class="ts-row-value p-mono">{{ formatUtc(parsedDate) }}</span>
          <button type="button" class="p-btn p-btn-sm" @click="copyText(formatUtc(parsedDate), 'UTC 时间')">复制</button>
        </div>
        <div class="ts-row">
          <span class="ts-row-label p-muted">ISO 8601</span>
          <span class="ts-row-value p-mono">{{ parsedDate.toISOString() }}</span>
          <button type="button" class="p-btn p-btn-sm" @click="copyText(parsedDate.toISOString(), 'ISO 时间')">复制</button>
        </div>
        <div class="ts-row">
          <span class="ts-row-label p-muted">星期 / 相对</span>
          <span class="ts-row-value">{{ WEEKDAYS[parsedDate.getDay()] }} · {{ formatRelative(parsedDate.getTime(), now) }}</span>
        </div>
        <div class="ts-row">
          <span class="ts-row-label p-muted">秒级时间戳</span>
          <span class="ts-row-value p-mono" data-ts-seconds>{{ Math.floor(parsedDate.getTime() / 1000) }}</span>
          <button type="button" class="p-btn p-btn-sm" data-ts-copy-seconds @click="copyText(String(Math.floor(parsedDate.getTime() / 1000)), '秒级时间戳')">复制</button>
        </div>
        <div class="ts-row">
          <span class="ts-row-label p-muted">毫秒时间戳</span>
          <span class="ts-row-value p-mono">{{ parsedDate.getTime() }}</span>
          <button type="button" class="p-btn p-btn-sm" @click="copyText(String(parsedDate.getTime()), '毫秒时间戳')">复制</button>
        </div>
      </div>
    </section>

    <section class="p-panel ts-card">
      <div class="ts-card-head">
        <div>
          <div class="ts-title">日期时间 → 时间戳</div>
          <div class="ts-desc p-muted">按本地时区换算</div>
        </div>
        <button type="button" class="p-btn p-btn-sm" @click="useNowForDate">填入当前时间</button>
      </div>
      <input v-model="dateInput" class="p-input ts-date-input" type="datetime-local" step="1" data-date-input />
      <div v-if="dateInputDate" class="ts-result" data-date-result>
        <div class="ts-row">
          <span class="ts-row-label p-muted">秒级</span>
          <span class="ts-row-value p-mono" data-date-seconds>{{ Math.floor(dateInputDate.getTime() / 1000) }}</span>
          <button type="button" class="p-btn p-btn-sm" @click="copyText(String(Math.floor(dateInputDate.getTime() / 1000)), '秒级时间戳')">复制</button>
        </div>
        <div class="ts-row">
          <span class="ts-row-label p-muted">毫秒级</span>
          <span class="ts-row-value p-mono">{{ dateInputDate.getTime() }}</span>
          <button type="button" class="p-btn p-btn-sm" @click="copyText(String(dateInputDate.getTime()), '毫秒时间戳')">复制</button>
        </div>
      </div>
      <div v-else class="ts-empty p-muted">选择日期时间后显示对应时间戳</div>
    </section>

    <transition name="p-fade">
      <div v-if="toast" class="p-toast" role="status" data-plugin-toast>{{ toast }}</div>
    </transition>
  </div>
</template>

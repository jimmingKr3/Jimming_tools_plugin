<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { basicSetup } from 'codemirror'
import { EditorState, Prec } from '@codemirror/state'
import { EditorView, keymap } from '@codemirror/view'
import { json } from '@codemirror/lang-json'
import { linter, lintGutter, type Diagnostic } from '@codemirror/lint'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { tags } from '@lezer/highlight'
import { errorMessage, jt } from '../../shared/jt'
import {
  compactJson,
  formatJson,
  validateJson,
  type JsonFormatResult
} from './json-core'

const api = jt()

const JSON_FILTERS = [
  { name: 'JSON 文件', extensions: ['json'] },
  { name: '所有文件', extensions: ['*'] }
]

const editorHost = ref<HTMLDivElement | null>(null)
const text = ref('')
const baseline = ref('')
const filePath = ref('')
const fileName = ref('')
const indent = ref<2 | 4>(2)
const busy = ref(false)
const cursorLine = ref(1)
const cursorColumn = ref(1)

type StatusKind = 'idle' | 'info' | 'ok' | 'error'
const status = ref<{ kind: StatusKind; text: string }>({ kind: 'idle', text: '' })
const isDirty = computed(() => text.value !== baseline.value)

let view: EditorView | null = null
let applying = false
let validateTimer: number | undefined
let worker: Worker | null = null
let workerSeq = 0
const pendingFormats = new Map<number, (result: JsonFormatResult) => void>()

const toast = ref('')
let toastTimer: number | undefined
function showToast(message: string, duration = 1800): void {
  toast.value = message
  if (toastTimer) window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => {
    toast.value = ''
  }, duration)
}

function setStatus(kind: StatusKind, message: string): void {
  status.value = { kind, text: message }
}

function updateCursor(state: EditorState): void {
  const head = state.selection.main.head
  const line = state.doc.lineAt(head)
  cursorLine.value = line.number
  cursorColumn.value = head - line.from + 1
}

function replaceDoc(next: string): void {
  if (!view) {
    text.value = next
    return
  }
  const current = view.state.doc.toString()
  if (current === next) return
  applying = true
  try {
    view.dispatch({
      changes: { from: 0, to: current.length, insert: next },
      selection: { anchor: 0 }
    })
  } finally {
    applying = false
  }
  text.value = next
}

// ---- CodeMirror 主题 / 高亮 / 诊断 ----
const jsonHighlight = HighlightStyle.define([
  { tag: tags.propertyName, color: 'var(--tok-key)' },
  { tag: tags.string, color: 'var(--tok-string)' },
  { tag: [tags.number, tags.bool, tags.null], color: 'var(--tok-number)' },
  { tag: [tags.brace, tags.squareBracket, tags.separator, tags.punctuation], color: 'var(--tok-punct)' }
])

const editorTheme = EditorView.theme({
  '&': { height: '100%', fontSize: '13px', backgroundColor: 'var(--p-surface)', color: 'var(--p-text)' },
  '.cm-scroller': { fontFamily: 'var(--p-mono)', lineHeight: '1.65', overflow: 'auto' },
  '.cm-content': { caretColor: 'var(--p-accent)', padding: '10px 0' },
  '.cm-gutters': {
    backgroundColor: 'var(--p-surface)',
    color: 'var(--p-faint)',
    border: 'none',
    borderRight: '1px solid var(--p-border)'
  },
  '.cm-activeLine': { backgroundColor: 'var(--p-hover)' },
  '.cm-activeLineGutter': { backgroundColor: 'var(--p-hover)', color: 'var(--p-text-soft)' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground': {
    backgroundColor: 'var(--p-accent-soft) !important'
  },
  '.cm-cursor': { borderLeftColor: 'var(--p-accent)', borderLeftWidth: '2px' },
  '.cm-foldPlaceholder': {
    backgroundColor: 'var(--p-surface-2)',
    border: '1px solid var(--p-border)',
    color: 'var(--p-muted)',
    padding: '0 6px'
  },
  '.cm-tooltip': {
    backgroundColor: 'var(--p-surface-2)',
    border: '1px solid var(--p-border-strong)',
    color: 'var(--p-text)'
  },
  '.cm-panels': { backgroundColor: 'var(--p-surface-2)', color: 'var(--p-text)' },
  '.cm-diagnostic-error': { borderLeftColor: 'var(--p-danger)', color: 'var(--p-text)' },
  '.cm-lintRange-error': {
    backgroundImage: 'none',
    textDecoration: 'underline wavy var(--p-danger)',
    textUnderlineOffset: '3px'
  },
  '.cm-lint-marker-error': { content: 'none' }
})

function jsonLinter(editorView: EditorView): Diagnostic[] {
  const content = editorView.state.doc.toString()
  if (!content.trim()) return []
  const result = validateJson(content)
  if (result.ok) return []
  const from = Math.max(0, Math.min(result.offset, content.length))
  const to = Math.max(from + 1, Math.min(content.length, from + Math.max(1, result.length)))
  return [
    {
      from,
      to: Math.min(to, content.length),
      severity: 'error',
      message: `第 ${result.line} 行第 ${result.column} 列：${result.message}`
    }
  ]
}

// ---- 校验提示 ----
function scheduleValidate(delay = 260): void {
  if (validateTimer) window.clearTimeout(validateTimer)
  validateTimer = window.setTimeout(() => {
    validateTimer = undefined
    const current = view?.state.doc.toString() ?? ''
    if (!current.trim()) {
      setStatus('idle', '')
      return
    }
    const result = validateJson(current)
    if (result.ok) setStatus('ok', 'JSON 合法')
    else setStatus('error', `第 ${result.line} 行第 ${result.column} 列：${result.message}`)
  }, delay)
}

// ---- 大文件时用 Worker 做格式化 / 压缩，避免卡住界面 ----
function ensureWorker(): Worker {
  if (worker) return worker
  worker = new Worker(new URL('./format.worker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = (event: MessageEvent<{ id: number; result: JsonFormatResult }>) => {
    const entry = pendingFormats.get(event.data.id)
    if (!entry) return
    pendingFormats.delete(event.data.id)
    entry(event.data.result)
  }
  worker.onerror = (event) => {
    for (const entry of pendingFormats.values()) {
      entry({ ok: false, message: event.message || '格式化线程异常', line: 1, column: 1, offset: 0 })
    }
    pendingFormats.clear()
  }
  return worker
}

function runWorkerTransform(mode: 'pretty' | 'compact', indentWidth: 2 | 4, content: string): Promise<JsonFormatResult> {
  const target = ensureWorker()
  const id = ++workerSeq
  return new Promise((resolve) => {
    pendingFormats.set(id, resolve)
    target.postMessage({ id, mode, indent: indentWidth, text: content })
  })
}

// ---- 操作：格式化 / 压缩 ----
async function runTransform(mode: 'pretty' | 'compact'): Promise<void> {
  if (!view || busy.value) return
  const content = view.state.doc.toString()
  if (!content.trim()) {
    setStatus('info', '内容为空：请先粘贴或打开一个 JSON 文件')
    showToast('内容为空，先粘贴或打开一个 JSON 文件', 2000)
    return
  }
  let result: JsonFormatResult
  if (content.length > 150_000) {
    busy.value = true
    try {
      result = await runWorkerTransform(mode, indent.value, content)
    } finally {
      busy.value = false
    }
  } else {
    result = mode === 'pretty' ? formatJson(content, indent.value) : compactJson(content)
  }
  if (!result.ok) {
    setStatus('error', `第 ${result.line} 行第 ${result.column} 列：${result.message}`)
    showToast('JSON 语法错误，原内容未被修改', 2200)
    return
  }
  replaceDoc(result.text)
  if (mode === 'pretty') {
    setStatus('ok', `已格式化（${indent.value} 空格缩进）`)
    showToast(`已格式化（${indent.value} 空格缩进）`, 1600)
  } else {
    setStatus('ok', '已压缩为单行')
    showToast('已压缩为单行', 1600)
  }
}

// ---- 操作：缩进宽度 ----
function chooseIndent(value: 2 | 4): void {
  if (indent.value === value) return
  indent.value = value
  void api.storage.set('indent', value).catch(() => undefined)
  showToast(`缩进切换为 ${value} 空格（格式化后生效）`, 1500)
}

// ---- 操作：打开 / 保存 ----
async function openFile(): Promise<void> {
  try {
    const result = await api.dialog.openFile({
      title: '打开 JSON 文件',
      encoding: 'utf8',
      filters: JSON_FILTERS
    })
    if (result.canceled || result.content === undefined) return
    let content = result.content
    if (content.charCodeAt(0) === 0xfeff) content = content.slice(1)
    replaceDoc(content)
    baseline.value = content
    filePath.value = result.path ?? ''
    fileName.value = result.name ?? ''
    if (content.trim()) {
      const validation = validateJson(content)
      if (validation.ok) setStatus('ok', 'JSON 合法')
      else setStatus('error', `第 ${validation.line} 行第 ${validation.column} 列：${validation.message}`)
    } else {
      setStatus('idle', '')
    }
    view?.focus()
    showToast(`已打开：${result.name ?? '文件'}`, 1600)
  } catch (error) {
    showToast(`打开失败：${errorMessage(error)}`, 2800)
  }
}

function stripExt(name: string): string {
  return name.replace(/\.json$/i, '') || name
}

async function saveFile(forceAs: boolean): Promise<void> {
  const content = view?.state.doc.toString() ?? text.value
  try {
    const result =
      !forceAs && filePath.value
        ? await api.dialog.saveFile({ path: filePath.value, content, filters: JSON_FILTERS })
        : await api.dialog.saveFileAs({
            content,
            defaultName: fileName.value || `${stripExt(fileName.value || 'untitled')}.json`,
            filters: JSON_FILTERS
          })
    if (result.canceled || !result.path) return
    filePath.value = result.path
    fileName.value = result.path.split(/[\\/]/).pop() ?? result.path
    baseline.value = content
    showToast(`已保存：${result.path}`, 2000)
  } catch (error) {
    showToast(`保存失败：${errorMessage(error)}`, 2800)
  }
}

// ---- 操作：复制 ----
async function copyAll(): Promise<void> {
  const content = view?.state.doc.toString() ?? ''
  if (!content.trim()) {
    showToast('没有可复制的内容', 1800)
    return
  }
  try {
    await api.clipboard.writeText(content)
    showToast('已复制 JSON 文本', 1600)
  } catch (error) {
    showToast(`复制失败：${errorMessage(error)}`, 2400)
  }
}

async function copyCompact(): Promise<void> {
  const content = view?.state.doc.toString() ?? ''
  if (!content.trim()) {
    showToast('没有可压缩的内容', 1800)
    return
  }
  const result = compactJson(content)
  if (!result.ok) {
    setStatus('error', `第 ${result.line} 行第 ${result.column} 列：${result.message}`)
    showToast('压缩失败：JSON 语法错误', 2200)
    return
  }
  try {
    await api.clipboard.writeText(result.text)
    showToast('已复制压缩结果', 1600)
  } catch (error) {
    showToast(`复制失败：${errorMessage(error)}`, 2400)
  }
}

onMounted(async () => {
  const savedIndent = await api.storage.get('indent').catch(() => null)
  if (savedIndent === 2 || savedIndent === 4) indent.value = savedIndent

  view = new EditorView({
    parent: editorHost.value as HTMLElement,
    state: EditorState.create({
      doc: '',
      extensions: [
        basicSetup,
        json(),
        lintGutter(),
        linter(jsonLinter, { delay: 320 }),
        editorTheme,
        syntaxHighlighting(jsonHighlight),
        Prec.highest(
          keymap.of([
            { key: 'Mod-s', run: () => (void saveFile(false), true) },
            { key: 'Mod-Shift-s', run: () => (void saveFile(true), true) },
            { key: 'Mod-o', run: () => (void openFile(), true) },
            { key: 'Mod-Shift-f', run: () => (void runTransform('pretty'), true) },
            { key: 'Mod-Shift-m', run: () => (void runTransform('compact'), true) }
          ])
        ),
        EditorView.updateListener.of((update) => {
          if (update.docChanged || update.selectionSet) updateCursor(update.state)
          if (update.docChanged) {
            text.value = update.state.doc.toString()
            if (!applying) scheduleValidate()
          }
        })
      ]
    })
  })
  view.focus()
})

onBeforeUnmount(() => {
  if (validateTimer) window.clearTimeout(validateTimer)
  if (toastTimer) window.clearTimeout(toastTimer)
  view?.destroy()
  view = null
  worker?.terminate()
  worker = null
  pendingFormats.clear()
})

// 供模板显示当前文件标题
const fileLabel = computed(() => fileName.value || '未命名.json')
</script>

<template>
  <div class="je-page">
    <header class="je-toolbar">
      <div class="je-group">
        <button type="button" class="p-btn p-btn-sm" data-json-open @click="openFile">打开</button>
        <button type="button" class="p-btn p-btn-sm" data-json-save @click="saveFile(false)">保存</button>
        <button type="button" class="p-btn p-btn-sm" data-json-save-as @click="saveFile(true)">另存为</button>
      </div>
      <span class="je-divider" aria-hidden="true"></span>
      <div class="je-group">
        <button type="button" class="p-btn p-btn-sm p-btn-primary" :disabled="busy" data-json-format @click="runTransform('pretty')">
          格式化
        </button>
        <button type="button" class="p-btn p-btn-sm" :disabled="busy" data-json-compact @click="runTransform('compact')">
          压缩
        </button>
        <div class="p-tabs je-indent-tabs" role="radiogroup" aria-label="缩进宽度">
          <button
            v-for="width in ([2, 4] as const)"
            :key="width"
            type="button"
            class="p-tab"
            :class="{ active: indent === width }"
            role="radio"
            :aria-checked="indent === width"
            :data-json-indent="width"
            @click="chooseIndent(width)"
          >
            {{ width }} 空格
          </button>
        </div>
      </div>
      <span class="je-divider" aria-hidden="true"></span>
      <div class="je-group">
        <button type="button" class="p-btn p-btn-sm" data-json-copy @click="copyAll">复制</button>
        <button type="button" class="p-btn p-btn-sm" data-json-copy-compact @click="copyCompact">复制压缩结果</button>
      </div>
      <span class="je-spacer"></span>
      <div class="je-file" :title="filePath || fileLabel">
        <span v-if="isDirty" class="je-dot" title="有未保存的修改"></span>
        <span class="je-file-name" data-json-file>{{ fileLabel }}</span>
      </div>
    </header>

    <div class="je-status" :class="`is-${status.kind}`" data-json-status>
      <span class="je-status-text">
        <template v-if="status.kind === 'error'">✕ {{ status.text }}</template>
        <template v-else-if="status.kind === 'ok'">✓ {{ status.text }}</template>
        <template v-else-if="status.kind === 'info'">{{ status.text }}</template>
        <template v-else>粘贴 JSON 文本，或打开 .json 文件开始编辑</template>
      </span>
      <span class="je-meta p-mono">
        <template v-if="isDirty">未保存 · </template>
        行 {{ cursorLine }}, 列 {{ cursorColumn }} · {{ text.length }} 字符
      </span>
    </div>

    <div class="je-editor-wrap p-panel">
      <div ref="editorHost" class="je-editor" data-json-editor></div>
      <div v-if="!text.trim()" class="je-placeholder" data-json-placeholder>
        <span class="je-placeholder-icon p-mono">{ }</span>
        <span>粘贴或打开一个 JSON 文件</span>
        <span class="je-placeholder-hint p-muted">Ctrl+Shift+F 格式化 · Ctrl+Shift+M 压缩 · Ctrl+O 打开 · Ctrl+S 保存</span>
      </div>
    </div>

    <transition name="p-fade">
      <div v-if="toast" class="p-toast" role="status" data-plugin-toast>{{ toast }}</div>
    </transition>
  </div>
</template>

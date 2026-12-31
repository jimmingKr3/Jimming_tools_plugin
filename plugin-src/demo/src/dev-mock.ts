// 浏览器版 window.jt 模拟宿主：让插件在普通浏览器里脱离 Jimming Tools 主程序独立运行调试。
// 只实现插件页面常用能力；真实主程序的行为与权限校验仍以主程序为准。
import type { JtFileFilter, JtOpenFileResult, JtPluginApi, JtSaveResult, ThemeName } from '../../shared/jt'

const STORAGE_PREFIX = 'jt-dev:demo-plugin:'
const DEFAULT_ARGS = new URLSearchParams(window.location.search).get('args') ?? ''

function detectTheme(): ThemeName {
  try {
    const saved = localStorage.getItem(`${STORAGE_PREFIX}theme`)
    if (saved === 'light' || saved === 'dark') return saved
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  } catch {
    return 'dark'
  }
}

function readStorage<T>(key: string): T | undefined {
  try {
    const raw = localStorage.getItem(STORAGE_PREFIX + key)
    return raw === null ? undefined : (JSON.parse(raw) as T)
  } catch {
    return undefined
  }
}

function writeStorage(key: string, value: unknown): void {
  try {
    localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(value))
  } catch {
    // 忽略隐私模式 / 存储配额错误
  }
}

function showDevToast(message: string): void {
  const toast = document.createElement('div')
  toast.textContent = message
  Object.assign(toast.style, {
    position: 'fixed',
    left: '50%',
    bottom: '68px',
    transform: 'translateX(-50%)',
    zIndex: '10000',
    padding: '8px 14px',
    borderRadius: '8px',
    background: 'rgba(22, 24, 31, 0.94)',
    color: '#e8eaf2',
    fontSize: '12.5px',
    boxShadow: '0 8px 24px rgba(0, 0, 0, 0.28)',
    pointerEvents: 'none'
  } satisfies Partial<CSSStyleDeclaration>)
  document.body.appendChild(toast)
  window.setTimeout(() => toast.remove(), 2200)
}

function readFileAs(file: File, encoding: 'utf8' | 'base64'): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(reader.error ?? new Error('读取文件失败'))
    reader.onload = () => {
      const result = reader.result
      if (encoding === 'base64' && typeof result === 'string') {
        resolve(result.slice(result.indexOf(',') + 1))
      } else {
        resolve(typeof result === 'string' ? result : '')
      }
    }
    if (encoding === 'base64') reader.readAsDataURL(file)
    else reader.readAsText(file, 'utf-8')
  })
}

function downloadFile(name: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = name
  anchor.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function installDevHost(): void {
  if ((window as unknown as { jt?: JtPluginApi }).jt) return

  let theme: ThemeName = detectTheme()
  const themeListeners = new Set<(next: ThemeName) => void>()

  function applyTheme(next: ThemeName, persist = true): void {
    theme = next
    document.documentElement.dataset.theme = next
    if (persist) writeStorage('theme', next)
    for (const listener of themeListeners) listener(next)
  }
  applyTheme(theme, false)

  const context = {
    id: 'demo-plugin',
    name: '插件开发示例',
    keyword: 'demo',
    description: '最小可运行插件开发示例：演示启动参数、插件存储、剪贴板与系统通知',
    args: DEFAULT_ARGS,
    permissions: ['clipboard', 'storage', 'notify'],
    get theme(): ThemeName {
      return theme
    }
  }

  const api: JtPluginApi = {
    plugin: {
      context,
      onThemeChange(callback) {
        themeListeners.add(callback)
        return () => themeListeners.delete(callback)
      }
    },
    clipboard: {
      async readText() {
        if (navigator.clipboard?.readText) return navigator.clipboard.readText()
        return ''
      },
      async writeText(text) {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(text)
          return true
        }
        const area = document.createElement('textarea')
        area.value = text
        area.style.position = 'fixed'
        area.style.opacity = '0'
        document.body.appendChild(area)
        area.select()
        const ok = document.execCommand('copy')
        area.remove()
        return ok
      },
      async readImage() {
        return null
      },
      async writeImage() {
        throw new Error('浏览器开发模拟器暂不支持写剪贴板图片')
      }
    },
    storage: {
      async get(key) {
        return readStorage(key)
      },
      async set(key, value) {
        writeStorage(key, value)
        return true
      },
      async remove(key) {
        localStorage.removeItem(STORAGE_PREFIX + key)
        return true
      },
      async clear() {
        for (let i = localStorage.length - 1; i >= 0; i -= 1) {
          const key = localStorage.key(i)
          if (key?.startsWith(STORAGE_PREFIX)) localStorage.removeItem(key)
        }
        return true
      }
    },
    notify: {
      async show(input) {
        const title = typeof input === 'string' ? input : input.title || '插件通知'
        const body = typeof input === 'string' ? '' : input.body || ''
        if ('Notification' in window) {
          if (Notification.permission === 'granted') {
            new Notification(title, { body })
            return true
          }
          if (Notification.permission !== 'denied') {
            const permission = await Notification.requestPermission()
            if (permission === 'granted') {
              new Notification(title, { body })
              return true
            }
          }
        }
        console.info('[jt-dev] notify:', title, body)
        showDevToast(`通知：${title}${body ? ` — ${body}` : ''}`)
        return true
      }
    },
    async openExternal(url) {
      window.open(url, '_blank', 'noopener,noreferrer')
      return true
    },
    http: {
      async request(request) {
        const timeout = request.timeoutMs ?? 15000
        const controller = new AbortController()
        const timer = window.setTimeout(() => controller.abort(), timeout)
        try {
          const response = await fetch(request.url, {
            method: request.method ?? 'GET',
            headers: request.headers,
            body: request.body,
            signal: controller.signal
          })
          const headers: Record<string, string> = {}
          response.headers.forEach((value, key) => {
            headers[key] = value
          })
          return {
            status: response.status,
            ok: response.ok,
            headers,
            body: await response.text()
          }
        } finally {
          window.clearTimeout(timer)
        }
      }
    },
    dialog: {
      openFile(options) {
        return new Promise<JtOpenFileResult>((resolve) => {
          const input = document.createElement('input')
          input.type = 'file'
          const filters: JtFileFilter[] | undefined = options?.filters
          if (filters?.length) {
            input.accept = filters.flatMap((item) => item.extensions.map((ext) => `.${ext}`)).join(',')
          }
          input.onchange = async () => {
            const file = input.files?.[0]
            if (!file) {
              resolve({ canceled: true })
              return
            }
            const encoding = options?.encoding ?? 'utf8'
            resolve({
              canceled: false,
              path: file.name,
              name: file.name,
              encoding,
              mime: file.type,
              content: await readFileAs(file, encoding)
            })
          }
          input.oncancel = () => resolve({ canceled: true })
          input.click()
        })
      },
      async saveFile(options) {
        return api.dialog.saveFileAs(options)
      },
      async saveFileAs(options): Promise<JtSaveResult> {
        const name = options.defaultName || options.path?.split(/[\\/]/).pop() || 'download.txt'
        const content = options.dataBase64
          ? atob(options.dataBase64)
          : options.content ?? ''
        downloadFile(name, content, 'application/octet-stream')
        return { canceled: false, path: name }
      }
    },
    capture: {
      async region() {
        throw new Error('浏览器开发模拟器暂不支持截图选区')
      }
    },
    ocr: {
      async recognize() {
        throw new Error('浏览器开发模拟器暂不支持 OCR')
      }
    }
  }

  ;(window as unknown as { jt: JtPluginApi }).jt = api

  // 跟随系统主题变化（与主程序「跟随系统」语义一致）
  window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', (event) => {
    applyTheme(event.matches ? 'dark' : 'light', false)
  })

  // 独立运行时的简易开发工具条：切换主题、修改启动参数、清空本地存储
  const bar = document.createElement('div')
  bar.id = 'jt-dev-bar'
  Object.assign(bar.style, {
    position: 'fixed',
    right: '12px',
    bottom: '12px',
    zIndex: '9999',
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    padding: '5px 8px',
    borderRadius: '10px',
    border: '1px solid rgba(128, 128, 128, 0.35)',
    background: 'rgba(22, 24, 31, 0.88)',
    color: '#cfd3e2',
    font: '12px/1.4 "Segoe UI", "Microsoft YaHei UI", sans-serif',
    boxShadow: '0 6px 18px rgba(0, 0, 0, 0.22)'
  } satisfies Partial<CSSStyleDeclaration>)
  bar.innerHTML = `
    <span style="opacity:.75">开发模拟器</span>
    <button data-dev-theme type="button" style="all:unset;cursor:pointer;padding:2px 6px;border-radius:6px;background:rgba(255,255,255,.1)">切换主题</button>
    <button data-dev-reset type="button" style="all:unset;cursor:pointer;padding:2px 6px;border-radius:6px;background:rgba(255,255,255,.1)">清空存储</button>
  `
  document.body.appendChild(bar)
  bar.querySelector('[data-dev-theme]')?.addEventListener('click', () => {
    applyTheme(theme === 'dark' ? 'light' : 'dark')
  })
  bar.querySelector('[data-dev-reset]')?.addEventListener('click', () => {
    void api.storage.clear()
    showDevToast('已清空本地模拟存储')
  })
}

/** 插件侧 window.jt 的类型化访问器（构建时打进各插件，不依赖核心运行时代码）。 */

export type ThemeName = 'light' | 'dark'

export interface JtPluginContext {
  id: string
  name: string
  keyword: string
  description: string
  args: string
  permissions: string[]
  theme: ThemeName
}

export interface JtOpenFileResult {
  canceled: boolean
  path?: string
  name?: string
  encoding?: 'utf8' | 'base64'
  mime?: string
  content?: string
}

export interface JtSaveResult {
  canceled: boolean
  path?: string
}

export interface JtOcrResult {
  text: string
  lines: string[]
}

export interface JtFileFilter {
  name: string
  extensions: string[]
}

export interface JtPluginApi {
  plugin: {
    context: JtPluginContext
    onThemeChange(callback: (theme: ThemeName) => void): () => void
  }
  clipboard: {
    readText(): Promise<string>
    writeText(text: string): Promise<boolean>
    readImage(): Promise<string | null>
    writeImage(dataUrl: string): Promise<boolean>
  }
  storage: {
    get(key: string): Promise<unknown>
    set(key: string, value: unknown): Promise<true>
    remove(key: string): Promise<true>
    clear(): Promise<true>
  }
  notify: {
    show(input: { title?: string; body?: string } | string): Promise<boolean>
  }
  openExternal(url: string): Promise<boolean>
  http: {
    request(request: {
      url: string
      method?: string
      headers?: Record<string, string>
      body?: string
      timeoutMs?: number
    }): Promise<{ status: number; ok: boolean; headers: Record<string, string>; body: string }>
  }
  dialog: {
    openFile(options?: {
      title?: string
      encoding?: 'utf8' | 'base64'
      filters?: JtFileFilter[]
    }): Promise<JtOpenFileResult>
    saveFile(options: {
      content?: string
      dataBase64?: string
      path?: string
      defaultName?: string
      filters?: JtFileFilter[]
    }): Promise<JtSaveResult>
    saveFileAs(options: {
      content?: string
      dataBase64?: string
      defaultName?: string
      filters?: JtFileFilter[]
    }): Promise<JtSaveResult>
  }
  capture: {
    region(): Promise<string>
  }
  ocr: {
    recognize(dataUrl: string): Promise<JtOcrResult>
  }
}

export function jt(): JtPluginApi {
  const api = (window as unknown as { jt?: JtPluginApi }).jt
  if (!api) throw new Error('window.jt 不可用：请通过 Jimming Tools 插件窗口打开')
  return api
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function errorCode(error: unknown): string {
  return typeof error === 'object' && error !== null && 'code' in error
    ? String((error as { code?: unknown }).code)
    : ''
}

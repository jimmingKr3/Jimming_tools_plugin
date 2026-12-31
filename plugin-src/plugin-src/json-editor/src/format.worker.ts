import { compactJson, formatJson, type JsonFormatResult } from './json-core'

interface FormatRequest {
  id: number
  mode: 'pretty' | 'compact'
  indent: 2 | 4
  text: string
}

self.onmessage = (event: MessageEvent<FormatRequest>) => {
  const { id, mode, indent, text } = event.data
  let result: JsonFormatResult
  try {
    result = mode === 'pretty' ? formatJson(text, indent) : compactJson(text)
  } catch (error) {
    result = {
      ok: false,
      message: error instanceof Error ? error.message : '格式化失败',
      line: 1,
      column: 1,
      offset: 0
    }
  }
  ;(self as unknown as Worker).postMessage({ id, result })
}

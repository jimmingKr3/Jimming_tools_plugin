import { isLosslessNumber, parse } from 'lossless-json'
import { ParseErrorCode, parseTree } from 'jsonc-parser'

export interface JsonValidationOk {
  ok: true
}

export interface JsonValidationFail {
  ok: false
  message: string
  offset: number
  length: number
  line: number
  column: number
}

export type JsonValidation = JsonValidationOk | JsonValidationFail

export type JsonFormatResult =
  | { ok: true; text: string }
  | { ok: false; message: string; line: number; column: number; offset: number }

const ERROR_MESSAGES: Record<number, string> = {
  [ParseErrorCode.InvalidSymbol]: '存在非法符号',
  [ParseErrorCode.InvalidNumberFormat]: '数字格式错误',
  [ParseErrorCode.PropertyNameExpected]: '缺少属性名（属性名需要用双引号包裹）',
  [ParseErrorCode.ValueExpected]: '缺少值',
  [ParseErrorCode.ColonExpected]: '缺少冒号',
  [ParseErrorCode.CommaExpected]: '缺少逗号',
  [ParseErrorCode.CloseBraceExpected]: '缺少右花括号 }',
  [ParseErrorCode.CloseBracketExpected]: '缺少右方括号 ]',
  [ParseErrorCode.EndOfFileExpected]: 'JSON 结束后存在多余内容',
  [ParseErrorCode.InvalidCommentToken]: 'JSON 不支持注释',
  [ParseErrorCode.UnexpectedEndOfComment]: '注释未闭合',
  [ParseErrorCode.UnexpectedEndOfString]: '字符串未闭合',
  [ParseErrorCode.UnexpectedEndOfNumber]: '数字意外结束',
  [ParseErrorCode.InvalidUnicode]: '无效的 Unicode 转义',
  [ParseErrorCode.InvalidEscapeCharacter]: '无效的转义字符',
  [ParseErrorCode.InvalidCharacter]: '字符串中包含非法字符'
}

/** 把字符偏移换算成 1 起始的行列 */
export function offsetToLineColumn(text: string, offset: number): { line: number; column: number } {
  const clamped = Math.max(0, Math.min(offset, text.length))
  let line = 1
  let lineStart = 0
  for (let i = 0; i < clamped; i += 1) {
    if (text.charCodeAt(i) === 10) {
      line += 1
      lineStart = i + 1
    }
  }
  return { line, column: clamped - lineStart + 1 }
}

/** 校验 JSON 语法并定位第一个错误（注释与尾逗号按严格 JSON 处理为错误） */
export function validateJson(text: string): JsonValidation {
  const errors: { error: number; offset: number; length: number }[] = []
  parseTree(text, errors, {
    disallowComments: true,
    allowTrailingComma: false,
    allowEmptyContent: false
  })
  if (errors.length === 0) return { ok: true }
  const first = errors[0]
  const { line, column } = offsetToLineColumn(text, first.offset)
  return {
    ok: false,
    message: ERROR_MESSAGES[first.error] ?? 'JSON 语法错误',
    offset: first.offset,
    length: first.length,
    line,
    column
  }
}

function serializeValue(value: unknown, indent: number, depth: number): string {
  if (value === null) return 'null'
  if (value === undefined) return 'null'
  if (typeof value === 'string') return JSON.stringify(value)
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : 'null'
  if (isLosslessNumber(value)) {
    // 保留原始数字文本（大整数、小数位数、指数写法都不改写）
    return value.toString()
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return '[]'
    if (indent === 0) return `[${value.map((item) => serializeValue(item, 0, depth + 1)).join(',')}]`
    const pad = ' '.repeat(indent * (depth + 1))
    const closePad = ' '.repeat(indent * depth)
    const items = value.map((item) => `${pad}${serializeValue(item, indent, depth + 1)}`)
    return `[\n${items.join(',\n')}\n${closePad}]`
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>
    const keys = Object.keys(record)
    if (keys.length === 0) return '{}'
    if (indent === 0) {
      return `{${keys.map((key) => `${JSON.stringify(key)}:${serializeValue(record[key], 0, depth + 1)}`).join(',')}}`
    }
    const pad = ' '.repeat(indent * (depth + 1))
    const closePad = ' '.repeat(indent * depth)
    const entries = keys.map((key) => `${pad}${JSON.stringify(key)}: ${serializeValue(record[key], indent, depth + 1)}`)
    return `{\n${entries.join(',\n')}\n${closePad}}`
  }
  return 'null'
}

function transformJson(text: string, indent: number): JsonFormatResult {
  const validation = validateJson(text)
  if (!validation.ok) {
    return {
      ok: false,
      message: validation.message,
      line: validation.line,
      column: validation.column,
      offset: validation.offset
    }
  }
  try {
    // lossless-json 把数字解析为 LosslessNumber（保留原始文本），键顺序保持原样
    const value = parse(text)
    return { ok: true, text: serializeValue(value, indent, 0) }
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : 'JSON 解析失败',
      line: 1,
      column: 1,
      offset: 0
    }
  }
}

/** 格式化：2 或 4 空格缩进，保留键顺序与数字原文 */
export function formatJson(text: string, indent: 2 | 4): JsonFormatResult {
  return transformJson(text, indent)
}

/** 压缩：去掉全部非必要空白输出单行，数字原文与键顺序保持不变 */
export function compactJson(text: string): JsonFormatResult {
  return transformJson(text, 0)
}

/** 判断文本是否已是格式化目标（幂等检查，可用于“已格式化”提示） */
export function isFormatted(text: string, indent: 2 | 4): boolean {
  const result = formatJson(text, indent)
  return result.ok && result.text === text
}

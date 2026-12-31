#!/usr/bin/env node
/**
 * 插件脚手架：生成一个无需构建步骤的原生 HTML/JS 插件模板。
 *
 *   npm run new:plugin -- my-plugin [keyword]
 *
 * 产物在 plugins-dev/<name>；把整个文件夹复制到
 *   %APPDATA%/JimmingTools/plugins/<name>
 * 再到管理窗口「插件」页点「刷新」即可安装。
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const rawName = (process.argv[2] || '').trim().toLowerCase()
if (!/^[a-z0-9][a-z0-9-]{1,38}$/.test(rawName)) {
  console.error('用法：npm run new:plugin -- <插件目录名/插件 id> [keyword]')
  console.error('  id 需为 2~39 位小写字母、数字或连字符，例如 my-plugin')
  process.exit(1)
}
const keyword = (process.argv[3] || rawName.replace(/[^a-z0-9]/g, '').slice(0, 12) || 'demo').toLowerCase()
if (!/^[a-z][a-z0-9-]{0,19}$/.test(keyword)) {
  console.error(`关键词无效：${keyword}（需小写字母开头，仅含小写字母、数字、连字符）`)
  process.exit(1)
}

const target = join(root, 'plugins-dev', rawName)
if (existsSync(target)) {
  console.error(`目录已存在：${target}`)
  process.exit(1)
}
mkdirSync(target, { recursive: true })

const manifest = {
  manifestVersion: 1,
  id: rawName,
  name: rawName,
  version: '1.0.0',
  keyword,
  entry: 'index.html',
  description: '我的第一个 Jimming Tools 插件',
  author: '',
  permissions: ['clipboard', 'storage', 'notify'],
  httpAllow: [],
  window: { width: 640, height: 480, minWidth: 480, minHeight: 360, resizable: true },
  permissionReasons: {
    clipboard: '演示复制文本到剪贴板',
    storage: '记住点击次数',
    notify: '演示系统通知'
  }
}

const html = `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <title>${rawName}</title>
    <link rel="stylesheet" href="./style.css" />
  </head>
  <body>
    <main class="page">
      <h1 id="title">加载中…</h1>
      <p class="muted" id="desc"></p>
      <p class="muted">启动参数：<code id="args"></code></p>
      <div class="row">
        <button id="inc">点击累加（storage）</button>
        <button id="copy">复制问候语（clipboard）</button>
        <button id="notify">发系统通知（notify）</button>
      </div>
      <p>已点击 <strong id="count">0</strong> 次</p>
      <p class="muted" id="toast"></p>
    </main>
    <script src="./app.js" defer></script>
  </body>
</html>
`

const appJs = `// 插件页面运行在沙箱里：没有 Node / require / process，只能使用 window.jt 暴露的受控 API。
// 注意：window.jt 已占用全局名 jt，传统脚本里不要写顶层 const jt = window.jt（模块脚本无此限制）。
;(() => {
const jt = window.jt
const ctx = jt.plugin.context

const $ = (id) => document.getElementById(id)
$('title').textContent = ctx.name
$('desc').textContent = ctx.description || ''
$('args').textContent = ctx.args || '（无）'

let count = 0

async function refresh() {
  const saved = await jt.storage.get('count')
  count = typeof saved === 'number' ? saved : 0
  $('count').textContent = String(count)
}

function toast(message) {
  $('toast').textContent = message
  window.clearTimeout(toast.timer)
  toast.timer = window.setTimeout(() => {
    $('toast').textContent = ''
  }, 1800)
}

$('inc').addEventListener('click', async () => {
  count += 1
  await jt.storage.set('count', count)
  $('count').textContent = String(count)
  toast('已保存到插件存储')
})

$('copy').addEventListener('click', async () => {
  try {
    await jt.clipboard.writeText('你好，来自 ' + ctx.name + ' 的问候')
    toast('已复制到剪贴板')
  } catch (error) {
    toast('失败：' + error.message)
  }
})

$('notify').addEventListener('click', async () => {
  try {
    await jt.notify.show({ title: ctx.name, body: '这是一条来自插件的系统通知' })
    toast('已发送通知')
  } catch (error) {
    toast('失败：' + error.message)
  }
})

refresh()
})()
`

const css = `:root {
  color-scheme: dark;
  --bg: #0f1014;
  --surface: #16181f;
  --border: rgba(255, 255, 255, 0.1);
  --text: #e8eaf2;
  --muted: #8a90a6;
  --accent: #6c7cff;
}
:root[data-theme='light'] {
  color-scheme: light;
  --bg: #f4f5f9;
  --surface: #ffffff;
  --border: rgba(15, 23, 42, 0.12);
  --text: #1b2233;
  --muted: #5f6980;
  --accent: #5566f0;
}
* { box-sizing: border-box; }
html, body { margin: 0; height: 100%; background: var(--bg); color: var(--text); font-family: 'Segoe UI', 'Microsoft YaHei UI', sans-serif; font-size: 13px; }
.page { padding: 18px 22px; }
h1 { margin: 0 0 4px; font-size: 17px; }
.muted { color: var(--muted); }
.row { display: flex; flex-wrap: wrap; gap: 8px; margin: 14px 0; }
button { height: 32px; padding: 0 12px; border: 1px solid var(--border); border-radius: 8px; background: var(--surface); color: var(--text); cursor: pointer; }
button:hover { border-color: var(--accent); }
code { color: var(--accent); }
`

const readme = `# ${rawName} 插件

脚手架生成的无构建插件（原生 HTML + JS + CSS）。

## 安装（开发时）

把整个 \`${rawName}\` 文件夹复制到：

\`%APPDATA%\\JimmingTools\\plugins\\${rawName}\`

然后打开管理窗口 →「插件」页 →「刷新」。启动器输入 \`${keyword}\` 回车即可打开。

## 说明

- 插件目录名必须与 manifest.json 的 \`id\` 一致（当前为 \`${rawName}\`）。
- 页面运行在沙箱中，没有 Node / require / process，只能通过 \`window.jt\` 调用已声明权限的 API。
- 已声明权限：clipboard、storage、notify；其他能力（files / http / openExternal 等）需要在 manifest.json 的 permissions 中声明后才会放行。
- 调整窗口尺寸请改 manifest.json 的 \`window\` 字段；页面不需要自己画标题栏（宿主会注入统一的 40px 顶栏）。
`

writeFileSync(join(target, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
writeFileSync(join(target, 'index.html'), html, 'utf8')
writeFileSync(join(target, 'app.js'), appJs, 'utf8')
writeFileSync(join(target, 'style.css'), css, 'utf8')
writeFileSync(join(target, 'README.md'), readme, 'utf8')

console.log(`已创建插件脚手架：${target}`)
console.log(`关键词：${keyword}`)
console.log(`安装：复制该文件夹到 %APPDATA%\\JimmingTools\\plugins\\${rawName}，然后在管理窗口「插件」页点「刷新」`)

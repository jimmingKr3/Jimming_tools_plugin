import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import vue from '@vitejs/plugin-vue'
import { build } from 'vite'
import { zipSync } from 'fflate'

/**
 * 构建 plugin-src 下的全部插件并发布到本仓库的 marketplace/：
 *  1) 每个插件用 Vite 打包到 dist-plugins/<manifest.id>/（base: './'，相对资源路径）；
 *  2) 全部插件打成 zip 放到 marketplace/plugins/；
 *  3) 生成 marketplace/catalog.json，其中 DEFAULT_PLUGINS 标记 default: true，
 *     主程序首次启动会读取该目录并校验 sha256 后拉取安装这些默认插件。
 *
 * 主程序默认市场地址：
 *   https://raw.githubusercontent.com/jimmingKr3/Jimming_tools_plugin/main/marketplace/catalog.json
 * 因此修改插件后执行 `npm run build` 并推送 marketplace/ 到 main 分支即可生效。
 */

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const srcRoot = join(root, 'plugin-src')
const distRoot = join(root, 'dist-plugins')
const marketOut = join(root, 'marketplace')
const marketPluginsOut = join(marketOut, 'plugins')
/** 固定 zip 内文件时间，保证同一份源码重复构建得到相同 sha256，便于增量提交与校验 */
const FIXED_ZIP_MTIME = new Date('2026-01-01T00:00:00Z')

/** 默认安装（主程序首次启动自动拉取安装）的插件 id */
const DEFAULT_PLUGINS = new Set(['builtin-qrcode', 'builtin-ocr', 'builtin-timestamp', 'json-editor'])
/** 市场目录里的展示顺序与标签 */
const MARKET_ORDER = ['builtin-qrcode', 'builtin-ocr', 'builtin-timestamp', 'json-editor', 'uuid-gen', 'base64-codec']
/** 仅保留在源码仓库用于开发示例与浏览器调试，不发布到插件市场 */
const MARKET_EXCLUDED_FOLDERS = new Set(['demo'])
const MARKET_TAGS = {
  'builtin-qrcode': ['二维码', '图片', '识图', '离线'],
  'builtin-ocr': ['OCR', '文字识别', '图片', '截图'],
  'builtin-timestamp': ['时间戳', '开发', '转换'],
  'json-editor': ['JSON', '开发', '编辑器'],
  'uuid-gen': ['UUID', '开发', '生成器'],
  'base64-codec': ['Base64', '编码', '开发']
}

function readManifest(pluginDir) {
  const manifestPath = join(pluginDir, 'manifest.json')
  if (!existsSync(manifestPath)) return null
  return JSON.parse(readFileSync(manifestPath, 'utf8'))
}

function collectFiles(dir, base = dir, map = new Map()) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    const stat = statSync(full)
    if (stat.isDirectory()) collectFiles(full, base, map)
    else map.set(relative(base, full).replace(/\\/g, '/'), new Uint8Array(readFileSync(full)))
  }
  return map
}

async function buildPlugin(folder) {
  const pluginDir = join(srcRoot, folder)
  const manifest = readManifest(pluginDir)
  if (!manifest) return null
  const outDir = join(distRoot, manifest.id)
  rmSync(outDir, { recursive: true, force: true })
  await build({
    root: pluginDir,
    base: './',
    configFile: false,
    logLevel: 'warn',
    publicDir: false,
    plugins: [vue()],
    worker: { format: 'es' },
    build: {
      outDir,
      emptyOutDir: true,
      target: 'chrome120',
      assetsInlineLimit: 0,
      sourcemap: false
    }
  })
  // manifest 不经过 Vite 打包，原样复制到产物根目录
  cpSync(join(pluginDir, 'manifest.json'), join(outDir, 'manifest.json'))
  return { manifest, outDir }
}

const folders = readdirSync(srcRoot, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && entry.name !== 'shared')
  .map((entry) => entry.name)
  .filter((folder) => !MARKET_EXCLUDED_FOLDERS.has(folder))
  .filter((folder) => existsSync(join(srcRoot, folder, 'manifest.json')))
  .sort()

if (folders.length === 0) {
  console.error('[build-plugins] 没有找到插件源码目录')
  process.exit(1)
}

rmSync(distRoot, { recursive: true, force: true })
mkdirSync(distRoot, { recursive: true })
rmSync(marketPluginsOut, { recursive: true, force: true })
mkdirSync(marketPluginsOut, { recursive: true })

const built = []
for (const folder of folders) {
  const started = Date.now()
  const result = await buildPlugin(folder)
  if (!result) continue
  const { manifest, outDir } = result
  built.push({ folder, manifest, outDir })
  console.log(`[build-plugins] ${folder} → ${manifest.id} v${manifest.version} (${Date.now() - started}ms)`)
}

// 插件市场：zip + catalog.json
const catalogItems = []
for (const { manifest, outDir } of built) {
  const files = collectFiles(outDir)
  const tree = {}
  for (const [rel, bytes] of files) tree[rel] = [bytes, { mtime: FIXED_ZIP_MTIME }]
  const zipBytes = zipSync(tree, { level: 6 })
  const zipName = `${manifest.id}-${manifest.version}.zip`
  writeFileSync(join(marketPluginsOut, zipName), zipBytes)
  const sha256 = createHash('sha256').update(zipBytes).digest('hex')
  catalogItems.push({
    id: manifest.id,
    name: manifest.name,
    version: manifest.version,
    description: manifest.description || '',
    author: manifest.author || '',
    keyword: manifest.keyword,
    permissions: manifest.permissions || [],
    ...(DEFAULT_PLUGINS.has(manifest.id) ? { default: true } : {}),
    downloadUrl: `plugins/${zipName}`,
    sha256,
    size: zipBytes.byteLength,
    tags: MARKET_TAGS[manifest.id] || []
  })
}
catalogItems.sort((a, b) => {
  const ia = MARKET_ORDER.indexOf(a.id)
  const ib = MARKET_ORDER.indexOf(b.id)
  if (ia !== -1 || ib !== -1) return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib)
  return a.id.localeCompare(b.id)
})
const catalog = {
  version: 1,
  name: 'Jimming Tools 插件市场',
  plugins: catalogItems
}
writeFileSync(join(marketOut, 'catalog.json'), `${JSON.stringify(catalog, null, 2)}\n`, 'utf8')
console.log(
  `[build-plugins] marketplace → ${catalogItems.length} 个插件，默认安装 ${catalogItems.filter((item) => item.default).length} 个（marketplace/catalog.json）`
)

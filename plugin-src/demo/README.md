# 插件开发示例（demo-plugin）

最小可运行插件：基于 Vue 3 + Vite + `window.jt`，演示启动参数、插件存储、剪贴板、系统通知与主题适配。

## 目录结构

```
demo/
├─ manifest.json      插件身份、关键词、权限与窗口尺寸
├─ index.html         页面入口（加载 src/main.ts）
└─ src/
   ├─ main.ts         挂载 Vue 应用 + 公共样式
   ├─ App.vue         示例界面与 window.jt 调用
   └─ style.css       示例样式
```

## 本地构建与运行

1. 在插件仓库根目录安装依赖：`npm install`
2. 构建：`npm run build`
   - 产物目录：`dist-plugins/demo-plugin/`
   - 安装包：`marketplace/plugins/demo-plugin-1.0.0.zip`
3. 安装到主程序（任选其一）：
   - 管理窗口 →「插件 → 已安装 → 导入 zip…」选择上面的 zip；
   - 把 `dist-plugins/demo-plugin/` 整个复制到 `%APPDATA%/JimmingTools/plugins/demo-plugin/`，再点「刷新」；
   - 或把插件仓库 `marketplace/catalog.json` 设为市场地址后在「插件市场」安装。
4. 启动器输入 `demo` 回车打开；输入 `demo 世界` 会把「世界」作为 `args` 传入示例的问候语。

修改代码后重新执行 `npm run build`，再重复安装（导入 zip 或覆盖目录后点「刷新」）即可看到效果。

## 基于 demo 开发新插件

1. 复制目录并重命名，例如复制 `plugin-src/demo` 为 `plugin-src/my-plugin`；
2. 修改 `plugin-src/my-plugin/manifest.json`：
   - `id` 必须等于插件目录名（`my-plugin`），且不能与现有插件重复；
   - `keyword` 为启动器触发词（小写字母开头，不能占用 `cmd` / `ipconfig`）；
   - `name` / `description` / `window` 按需调整；
   - 用到的 API 必须在 `permissions` 中声明（可用权限见主程序 `src/shared/plugin.ts` 的 `PLUGIN_PERMISSIONS`）。
3. 在 `src/App.vue` 中改写界面与逻辑；
4. 可选：在 `scripts/build-plugins.mjs` 的 `MARKET_TAGS` 中为新插件补充标签；
5. 执行 `npm run build`，在 `dist-plugins/<id>/` 与 `marketplace/plugins/<id>-<version>.zip` 得到产物。

> 提示：如果只想写一个不用构建的纯 HTML/JS 插件，可在插件仓库执行 `npm run new:plugin -- my-plugin [keyword]`，脚手架会生成到 `plugins-dev/my-plugin/`。

## 常用 API（`window.jt`）

| API | 说明 | 需要权限 |
| --- | --- | --- |
| `jt.plugin.context` | 插件上下文：`id / name / keyword / args / theme` | 无 |
| `jt.storage.get / set / remove / clear` | 按插件隔离的持久化存储（512KB） | `storage` |
| `jt.clipboard.readText / writeText / readImage / writeImage` | 剪贴板读写 | `clipboard` |
| `jt.notify.show` | 系统通知 | `notify` |
| `jt.dialog.openFile / saveFile / saveFileAs` | 文件对话框读写 | `files` |
| `jt.openExternal` | 用系统浏览器打开 http(s) 链接 | `openExternal` |
| `jt.http.request` | 受 `httpAllow` 域名白名单约束的 HTTP 请求 | `http` |
| `jt.capture.region / jt.ocr.recognize` | 截图选区与文字识别 | `capture` / `ocr` |

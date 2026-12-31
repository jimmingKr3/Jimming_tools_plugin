# Jimming Tools 插件仓库

主程序仓库：[jimmingKr3/Jimming_tools](https://github.com/jimmingKr3/Jimming_tools)。

本仓库独立承载 Jimming Tools 的插件代码与插件市场发布物，主程序安装包不再内置任何插件：

- `plugin-src/`：全部插件源码（Vue 3 + Vite）
  - `qrcode`（二维码工具，ID `builtin-qrcode`，关键词 `qr`）
  - `ocr`（截图识字，ID `builtin-ocr`，关键词 `ocr`）
  - `timestamp`（时间戳转换，ID `builtin-timestamp`，关键词 `ts`）
  - `json-editor`（JSON 编辑器，关键词 `json`）
  - `uuid-gen`（UUID 生成器，关键词 `uuid`）
  - `base64-codec`（Base64 编解码，关键词 `b64`）
  - `demo/`（最小可运行插件开发示例，关键词 `demo`，见 `plugin-src/demo/README.md`）
  - `shared/`：插件公共样式与 `window.jt` 类型封装
- `scripts/build-plugins.mjs`：构建全部插件 → 打包 zip → 生成 `marketplace/catalog.json`
- `scripts/create-plugin.mjs`：生成无需构建的原生 HTML/JS 插件脚手架
- `marketplace/`：对外发布的插件市场目录
  - `catalog.json`：市场目录（`downloadUrl` 为相对路径，相对目录地址解析）
  - `plugins/<id>-<version>.zip`：插件压缩包

## 插件列表

以下列表与 [`marketplace/catalog.json`](marketplace/catalog.json) 保持一致（构建时自动生成）：

| 插件 | ID | 关键词 | 说明 | 版本 | 默认安装 |
| --- | --- | --- | --- | --- | --- |
| 二维码工具 | `builtin-qrcode` | `qr` | 生成二维码，识别图片 / 剪贴板中的二维码 | 1.0.1 | ✅ |
| 截图识字 | `builtin-ocr` | `ocr` | 框选屏幕区域或粘贴图片，离线识别中英文文字 | 1.0.0 | ✅ |
| 时间戳转换 | `builtin-timestamp` | `ts` | Unix 时间戳与日期时间互转 | 1.0.0 | ✅ |
| JSON 编辑器 | `json-editor` | `json` | 格式化、压缩、校验并定位错误行列，支持大整数与文件读写 | 1.0.0 | ✅ |
| UUID 生成器 | `uuid-gen` | `uuid` | 批量生成 UUID v4，可切换大写与连字符并一键复制 | 1.0.0 | — |
| Base64 编解码 | `base64-codec` | `b64` | UTF-8 文本与 Base64 互转，支持一键复制与交换 | 1.0.0 | — |

另有 `plugin-src/demo/` 为最小可运行插件开发示例，随构建产出但不作为市场插件维护。

## 默认安装插件

`scripts/build-plugins.mjs` 中的 `DEFAULT_PLUGINS` 标记默认安装插件（`builtin-qrcode`、`builtin-timestamp`、`json-editor`），构建时会在 `catalog.json` 对应条目写入 `"default": true`。

主程序首次启动（以及升级后）会：

1. 拉取默认市场目录 `https://raw.githubusercontent.com/jimmingKr3/Jimming_tools_plugin/main/marketplace/catalog.json`；
2. 读取 `default: true` 的条目；
3. 对尚未安装或版本较旧的默认插件下载 zip，校验大小与 `sha256` 后安装到用户插件目录 `%APPDATA%/JimmingTools/plugins/<id>/`；
4. 用户主动卸载过的默认插件不会自动重装，可在管理窗口「插件 → 已安装 → 恢复默认」从市场重新拉取安装。

市场缓存不可用（离线）时，主程序沿用上次拉取并缓存的默认插件元数据，已安装插件可正常使用。

## 开发与发布

```bash
npm install
npm run dev:demo       # 独立运行 demo 插件（浏览器 + 模拟 window.jt，不需要主程序）
npm run build          # 构建全部插件，输出 dist-plugins/ 与 marketplace/
npm run new:plugin -- my-plugin [keyword]   # 可选的独立插件脚手架（输出到 plugins-dev/）
```

### 从 demo 开始开发插件

`plugin-src/demo/` 是一个最小可运行示例（Vue 3 + Vite + `window.jt`），已包含在构建与插件市场中：

- **独立调试**：执行 `npm run dev:demo` 会在浏览器打开 `http://localhost:5199/dev.html`，自带 `window.jt` 模拟宿主（localStorage 存储 / 浏览器剪贴板 / Notification / 主题切换），支持热更新，无需启动主程序；
- 复制 `plugin-src/demo` 为新的插件目录（如 `plugin-src/my-plugin`）；
- 修改 `manifest.json` 的 `id`（必须与目录名一致）、`name`、`keyword`、`permissions` 与 `window`；
- 修改 `src/App.vue` 与 `src/style.css`；
- 执行 `npm run build`，把 `dist-plugins/<id>/` 复制到用户插件目录或在管理窗口导入 `marketplace/plugins/<id>-<version>.zip`；
- 启动器输入新关键词回车即可调试。更详细的 API 与步骤见 [`plugin-src/demo/README.md`](plugin-src/demo/README.md)。

发布流程：

1. 修改 `plugin-src/` 下插件源码（版本号在各自 `manifest.json`）；
2. 执行 `npm run build` 重新生成 `marketplace/catalog.json` 与 `marketplace/plugins/*.zip`；
3. 提交并推送 `marketplace/` 到 `main` 分支（GitHub raw 直接提供目录与 zip 下载），主程序刷新市场或下次启动即可获取更新。

本地调试时可在主程序里把市场地址填成本仓库的 `marketplace/catalog.json` 绝对路径，或设置环境变量 `JT_MARKETPLACE_URL` 指向该文件。

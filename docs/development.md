# 开发与测试

使用 Node.js 24 或更新版本。首次运行 `npm ci`。

## Codex 内置浏览器预览

启动 Vite 并在内置浏览器打开 [侧栏预览](http://127.0.0.1:5173/src/sidepanel/)。

```bash
npm run dev -- --host 127.0.0.1 --port 5173
```

预览使用真正的 React 界面、本地模拟回复与网页夹具。设置和对话只存于预览标签页的 `sessionStorage`。用 [多段注释预览](http://127.0.0.1:5173/src/sidepanel/?demo=selection) 检查移除和发送，用 [首次配置预览](http://127.0.0.1:5173/src/sidepanel/?demo=setup) 检查空安装状态。模拟数据由 Vite 开发入口加载。一般使用 320px 和 420px 视口复查布局与深浅主题。

## 自动验证

```bash
npm test
npm run build
```

快速测试包括旧设置迁移、并发保存、请求隔离、流式返回和网页内容拼装。

扩展原生能力由独立 Chromium 验证。首次执行浏览器安装，之后可重复运行验证命令。

```bash
npx playwright install chromium --no-shell
npm run test:extension
```

测试使用临时 Chromium 用户目录，自动构建并加载 `dist`。本地假网关检查真正发送的模型与测试 Key。侧栏从网页悬浮按钮和浏览器工具栏分别打开，测试会检查真实的侧栏上下文。需要观察 Chromium 界面时用 `SIDEBAR_HEADFUL=1 npm run test:extension`。使用 `SIDEBAR_SCREENSHOTS=/绝对目录 npm run test:extension` 可另存原生界面快照。

Vite 构建侧栏和[独立设置页](http://127.0.0.1:5173/src/options/)，`scripts/build-worker.mjs` 生成单文件后台。开发构建会保留上一次的资源供已经打开的页面使用。发布时从干净的检出构建。构建后在扩展管理页重新加载，再刷新已打开的测试网页。

图标源文件位于 `public/icons/icon.svg`。修改后运行 `npm run icons` 重新生成工具栏和网页按钮用的 PNG。

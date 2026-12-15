# AI Sidebar

这是 React 和 TypeScript 编写的 Chrome Manifest V3 扩展。侧栏通过 `sidepanel` 端口连接后台，内容脚本为网页提供悬浮按钮、划词工具栏和上下文采集。

## 按改动查文档

- 欢迎页、输入区、快捷工具、流式消息和编辑重发见 [侧栏对话](docs/frontend/chat.md)。
- API Key、端点、模型管理、站点恢复和偏好见 [设置](docs/frontend/settings.md)。
- 会话搜索、排序、重命名、置顶和导出见 [历史记录](docs/frontend/history.md)。
- 端口协议、设置迁移、请求、停止和窗口路由见 [MV3 后台](docs/extension/worker.md)。
- 正文、选区、图片和发送范围见 [网页上下文](docs/extension/page-context.md)。网页入口及注入规则见 [内容脚本](docs/extension/content-script.md)。

## 验证

用 `npm run dev` 启动本地预览，在 Codex 内置浏览器打开 Vite 的 `/src/sidepanel/`，走查受影响的界面。改动涉及扩展存储、安装、后台、页面注入、Chrome 侧栏 API 或手势时，运行独立 Chromium 测试。安装和入口见 [开发与测试](docs/development.md)。

改动持久字段时一起检查共享类型、默认值与旧数据迁移。模型的 `uid` 标识扩展中的模型，API 使用 `id`。更新受改动影响的文档段落。

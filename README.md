# AI Sidebar - Chrome Extension

在浏览器侧边栏中与任意 OpenAI 兼容 AI 服务对话的扩展（自用）。

## 功能特性

- 通用 OpenAI 兼容后端：配置 `base_url + api_key` 即可接入（Chat2API / 中转站 / 官方 API 均可）
- 多模型管理：从 `/models` 拉取列表，收藏常用模型，侧边栏 Header 一键切换、删除
- 网页上下文：选中文字 → 右键"问 AI" → 带页面标题/URL/选中内容提问
- 多轮对话 + 流式输出 + Markdown 渲染
- 对话历史持久化（chrome.storage）
- 页面悬浮按钮（FAB）：右下角一键唤起侧边栏，可拖动、位置记忆
- 设置页"测试连接"按钮，真实验证 API 可达性

## 开发环境

### 安装依赖

```bash
npm install
```

### 构建

```bash
npm run build
```

### 开发模式

```bash
npm run dev
```

## 在 Chrome 中加载扩展

1. 打开 `chrome://extensions/`
2. 右上角打开**「开发者模式」**
3. 点击**「加载已解压的扩展程序」**
4. 选择项目的构建输出目录 `dist`
5. 扩展出现在列表中，工具栏会出现扩展图标

## 使用方法

1. 点击扩展图标或网页右下角悬浮按钮打开侧边栏
2. 在侧边栏点设置（齿轮）→ 填 `base_url`、`api_key` → 点「测试连接」
3. 点「从 API 拉取模型」→ 选想要的模型点「+ 收藏」→ 保存
4. 在侧边栏 Header 模型下拉框中切换激活模型
5. 输入消息开始对话；或网页选中文字 → 右键「问 AI」带上下文提问

## 项目结构

```
ai-sidebar-extension/
├── public/
│   ├── manifest.json            # Chrome MV3 配置
│   ├── content/content-script.js # 网页上下文采集 + FAB
│   └── icons/
├── src/
│   ├── background/service-worker.ts  # API 调用 + SSE 流式 + 消息路由
│   ├── sidepanel/               # 侧边栏 UI (React)
│   │   ├── components/          # ChatInput/ChatMessage/ConversationList/SettingsPanel/ModelSwitcher/StatusBar
│   │   ├── context/ChatContext.tsx
│   │   └── App.tsx
│   └── shared/                  # 类型、常量、消息工具
├── dist/                        # 构建输出（加载此目录）
└── package.json
```

## 注意事项

- `host_permissions: ["<all_urls>"]` 是 service worker `fetch()` 外部 API 绕过 CORS 的必要配置
- 修改代码后需在 `chrome://extensions/` 点刷新按钮重新加载扩展
- FAB 在 `chrome://` 等受限页面不注入（content_scripts 不匹配）

## 技术栈

- React 18 + TypeScript
- Vite 构建工具
- Tailwind CSS
- Chrome Extension Manifest V3

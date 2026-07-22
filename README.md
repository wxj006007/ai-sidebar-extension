# AI Sidebar - Chrome Extension

在浏览器侧边栏中与任意 OpenAI 兼容 AI 服务对话的扩展。不是简单的网页 AI 搬运，而是一个带 agent 性质的项目：系统会主动组织网页上下文与指令（预设技能、智能上下文装配），而非被动转发。

## 功能特性

### 对话
- 通用 OpenAI 兼容后端：配置 `base_url + api_key` 即可接入（官方 API / 中转站 / Chat2API 均可）
- 流式输出 + 思考过程（reasoning）折叠展示 + Markdown 渲染与代码高亮
- 多轮对话：网页上下文随消息固化进历史，追问不失忆；滑动窗口（首轮保留 + 最近 18 条）防止 token 膨胀
- 多会话管理：历史列表、空占位对话自动清理、持久化（chrome.storage）

### 网页上下文（核心能力）
- **选中问 AI**：选中文字 → 右键「问 AI」，自动附带「片段 + 前后约 2000 字符上下文窗口」，解决指代类问题（"它""这段话"）；设置中可切换 窗口 / 完整正文 / 仅片段 三档
- **附加当前页**：输入卡片一键把当前页面正文挂为上下文（智能提取主内容，自动剔除导航、页脚、脚本等噪音）
- **总结当前页**（技能）：右键菜单或空状态按钮一键触发，内置总结 prompt + 完整正文，输出页面类型、核心要点与立场

### 模型管理
- 从 `/models` 拉取列表收藏，或手动添加
- 每个模型可编辑**别名**与**独立 API Key**（为空回落全局 Key）
- 连通性测试与拉取模型相互独立
- 输入卡片内 pill 一键切换激活模型

### 悬浮窗（FAB）
- 页面右侧圆形图标，点击唤起侧边栏
- 支持上下拖拽，位置跨页面记忆同步
- 悬停出现小叉叉，可按站点隐藏；设置中统一管理与恢复

## 开发环境

```bash
npm install
npm run build   # tsc -b && vite build，输出 dist/
npm run dev     # 开发模式
```

## 在 Chrome 中加载扩展

1. 打开 `chrome://extensions/`
2. 右上角打开**「开发者模式」**
3. 点击**「加载已解压的扩展程序」**，选择 `dist` 目录
4. 修改代码重新构建后，在 `chrome://extensions/` 点刷新，并重开侧边栏

## 使用方法

1. 点扩展图标或网页右侧悬浮按钮打开侧边栏
2. 设置（齿轮）→ 填 `base_url`、`api_key` → 「测试连接」→ 「从 API 拉取模型」收藏 → 保存
3. 输入卡片左下角 pill 切换模型，开始对话
4. 网页中选中文字 → 右键「问 AI」；空白处右键 →「总结当前页」

## 项目结构

```
ai-sidebar-extension/
├── public/
│   ├── manifest.json             # Chrome MV3 配置
│   ├── content/content-script.js # 正文智能提取 + 悬浮窗 FAB（纯 JS IIFE）
│   └── icons/
├── src/
│   ├── background/service-worker.ts  # API 调用 + SSE 流式 + 右键菜单 + 消息路由 + 设置迁移
│   ├── shared/
│   │   ├── types.ts              # 类型（Settings/SavedModel/PageContext/消息枚举）
│   │   ├── constants.ts          # 常量（默认设置/prompt/窗口参数）
│   │   └── context-format.ts     # 上下文拼装纯逻辑（窗口切片/prompt 结构）
│   └── sidepanel/                # 侧边栏 UI (React)
│       ├── components/           # ChatInput/ChatMessage/ConversationList/SettingsPanel/ModelSwitcher
│       ├── context/ChatContext.tsx # 状态 + 发送链路 + 技能调度
│       └── App.tsx
├── dist/                         # 构建输出（加载此目录）
└── package.json
```

## 注意事项

- `host_permissions: ["<all_urls>"]` 是 service worker `fetch()` 外部 API 绕过 CORS 的必要配置
- FAB 在 `chrome://` 等受限页面不注入（content_scripts 不匹配）
- content script 为纯 JS 手写维护，其中 `PAGE_TEXT_MAX_LENGTH`、`SETTINGS_KEY` 需与 `src/shared/constants.ts` 手动保持同步
- 设置数据迁移统一在 background `getSettings()` 中完成，旧版本数据自动升级

## 技术栈

- React 18 + TypeScript
- Vite 构建工具
- Tailwind CSS
- Chrome Extension Manifest V3

# AI 侧边栏浏览器插件 — 需求汇报

## 一、项目定位

一个基于 Chromium 内核的浏览器插件，定位为 **AI 浏览器助手**。当前阶段只实现**基础 AI 问答**：用户在网页选中片段后，将选中内容 + 当前网页上下文打包发送给 AI，在侧边栏获得回答。**仅自用，不上线。**

---

## 二、核心决策（已确认）

| 议题 | 决策 | 理由 |
|------|------|------|
| **AI 后端** | 通用 OpenAI 兼容客户端，配置 `base_url + api_key + model` | 单纯接入 API，不与任何单一服务绑定 |
| **网络架构** | 插件直连 base_url，无需自建服务器 | 自用场景，本地直连最简、延迟最低 |
| **UI 形态** | Side Panel 侧边栏 | 不会失焦关闭，适合多轮对话 |
| **对话能力** | 多轮对话（维护 messages 数组） | 成本几乎为零 |
| **代码基础** | 复用现有 UI，重写通信层 | 不浪费已有成果 |
| **上下文策略** | 选中优先，可选附带页面正文 | token 可控，灵活 |
| **触发方式** | 右键菜单"问 AI" | 实现简单稳定 |
| **模型选择** | 自动拉取 `/models` 列表 + 手填兜底 | 智能且有降级方案 |

---

## 三、现有代码资产盘点

项目位于 `D:\Dev\code\ai-sidebar-extension`，技术栈 **React 18 + TypeScript + Vite + Tailwind + Manifest V3**。

**可复用（保留）：**
- 侧边栏完整 UI：对话组件、消息气泡、输入框、对话列表、状态栏（含少量 chatglm 硬编码文案，需清理）
- 多对话管理 + `chrome.storage` 持久化（`ChatContext` 状态机完整）
- 流式输出 UI 逻辑、Markdown 渲染框架
- manifest.json、图标、构建配置齐全，依赖已安装

**需重写/删除：**
- `content/chatglm-bridge.ts` — 旧的 DOM 抓取路线（往 chatglm.cn 页面塞文字 + MutationObserver 抓回复），已否定
- `background/service-worker.ts` — 仅做消息中转，不会调 API
- `shared/constants.ts` — `CHATGLM_URL` / `CHATGLM_URL_PATTERN` 常量需删除
- `public/manifest.json` — description 与 content_scripts.matches 仍绑定 chatglm.cn，需清理
- UI 硬编码文案 — `StatusBar.tsx` 的"智谱清言"标签、`App.tsx` 空状态"请先打开 chatglm.cn 并登录"、`service-worker.ts` 错误文案需替换
- **缺失**：网页选中文本 + 页面上下文采集功能（核心需求）

---

## 四、功能需求清单

### 4.1 页面上下文采集（新增，核心）
- Content Script 注入所有网页
- 采集：选中文本 `window.getSelection()`、页面标题、URL
- 可选采集：页面正文摘要（截断，开关控制）

### 4.2 API 通信（重写）
- Background 从 storage 读 `base_url / api_key / model`
- `fetch` 调 `/chat/completions`，`stream: true` 走 SSE 流式
- 流式 chunk 转发侧边栏（复用现有 chunk→UI 机制）

### 4.3 上下文组装
- 选中文本为主体，页面标题 + URL 为背景
- 是否附带正文摘要由开关决定
- 拼装为 system / user prompt

### 4.4 设置页（新增）
- 配置项：`base_url`、`api_key`、`model`
- 模型自动拉取：`GET {base_url}/models` 填充下拉框
- 手填兜底：后端不支持 `/models` 时可手动输入模型名

### 4.5 触发交互
- `chrome.contextMenus` 右键菜单"问 AI"
- 选中文字 → 右键 → 打开侧边栏并自动带上下文提问

### 4.6 对话管理（复用）
- 多轮对话、对话历史持久化、Markdown 渲染、流式显示

---

## 五、目标架构

```
┌─────────────────────────────────────┐
│         浏览器 (Chromium)            │
│  ┌──────────┐    ┌───────────────┐  │
│  │ Content   │───▶│ Background(SW)│  │
│  │ Script    │    │ • 读取配置    │  │
│  │ • 选中文本 │    │ • 调 OpenAI   │  │
│  │ • 页面上下文│   │   兼容接口    │  │
│  │ • 右键菜单 │    │ • SSE 流式转发│  │
│  └──────────┘    └───────┬───────┘  │
│  ┌──────────┐  ┌─────────┴──────┐   │
│  │ SidePanel │◀─┤  设置页(配置)   │   │
│  │ 对话 UI   │  └────────────────┘   │
│  └──────────┘                       │
└──────────────┬──────────────────────┘
               │ fetch /v1/chat/completions
               ▼
   base_url（可切换）:
   • Chat2API   http://localhost:8080/v1   ← 默认
   • 中转站     https://.../v1
   • 官方 API   https://api.deepseek.com/v1 等
```

---

## 六、待办（下一步实现顺序）

1. 删除 `chatglm-bridge.ts`，清理 `constants.ts` 中 CHATGLM 常量、manifest 中 chatglm.cn 绑定、UI 硬编码文案
2. 新增通用 content script（选中采集 + 页面上下文 + 右键菜单）
3. 重写 background 为 OpenAI 兼容 API 客户端（SSE 流式）
4. 新增设置页（base_url / api_key / model + 自动拉取模型）
5. 实现上下文组装逻辑
6. 联调：Chat2API 本地测通 → 验证切换其他后端

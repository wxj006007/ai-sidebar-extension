# 修复 AI 侧边栏插件：连接、模型管理、悬浮启动

## Context（为什么做）

用户配置好后无法正常连接 AI、模型拉取功能失效、模型也无法在下拉框中切换/删除。经过代码审查，根因有三类：

1. **`manifest.json` 缺 `host_permissions`** → service worker 的 `fetch()` 跨域被拦，`/chat/completions` 和 `/models` 都失败。这是"连不上"和"拉不到模型"的根本原因。
2. **拉取到的模型列表只在组件本地 state**（[SettingsPanel.tsx:12](file:///d:/Dev/code/ai-sidebar-extension/src/sidepanel/components/SettingsPanel.tsx) 的 `useState<string[]>([])`），关闭设置页就丢，看起来像"模型没保存"。
3. **连接状态是假的**（[service-worker.ts:83-85](file:///d:/Dev/code/ai-sidebar-extension/src/background/service-worker.ts) 无条件返回 connected），无法反映真实情况。

用户期望（对标 Trae）：
- 多模型管理：可添加、可在下拉框快速切换、可删除
- 配置就绪指示 + 测试连接按钮
- 新增：页面悬浮按钮（FAB）快速打开侧边栏

## 目标产出

修复后插件应能：填好 baseUrl/apiKey → 点"测试连接"真实可达 → 拉取 /models → 把想要的模型加入收藏 → 在侧边栏 Header 下拉框一键切换/删除 → 页面右下角悬浮按钮一键唤起侧边栏。

---

## 实现步骤

### Step 1：修复 manifest（致命，最先做）

**文件**：[public/manifest.json](file:///d:/Dev/code/ai-sidebar-extension/public/manifest.json)

在 `permissions` 同级新增：
```json
"host_permissions": ["<all_urls>"]
```

理由：MV3 service worker `fetch()` 外部 API 必须有 host_permissions 才能绕过 CORS。`<all_urls>` 适配需求中"可切换 Chat2API / 中转站 / 官方 API"的任意 base_url 场景。

### Step 2：扩展 Settings 数据模型

**文件**：[src/shared/types.ts](file:///d:/Dev/code/ai-sidebar-extension/src/shared/types.ts)、[src/shared/constants.ts](file:///d:/Dev/code/ai-sidebar-extension/src/shared/constants.ts)

`Settings` 接口新增 `savedModels: string[]`：
```typescript
export interface Settings {
  baseUrl: string;
  apiKey: string;
  model: string;            // 当前激活模型（应为 savedModels 之一，或空）
  includePageText: boolean;
  savedModels: string[];    // 用户收藏的模型列表（持久化、可删）
}
```

`DEFAULT_SETTINGS` 加 `savedModels: []`。

**文件**：[src/shared/types.ts](file:///d:/Dev/code/ai-sidebar-extension/src/shared/types.ts)

`MessageType` 枚举新增：
- `OPEN_SIDEPANEL`（Content Script → Background，FAB 触发）
- `TEST_CONNECTION`（Side Panel → Background，测试连接）

### Step 3：重写 SettingsPanel 的 Model 区域

**文件**：[src/sidepanel/components/SettingsPanel.tsx](file:///d:/Dev/code/ai-sidebar-extension/src/sidepanel/components/SettingsPanel.tsx)

替换现有"Model 输入框 + datalist"区块为三段式：

1. **拉取区**：保留"拉取模型列表"按钮。拉取成功后展示一个临时勾选列表，每项有 `+` 按钮 → 加入 `form.savedModels`（去重）。
2. **手动添加区**：一个输入框 + "添加"按钮 → push 到 `form.savedModels`（去重）。
3. **已收藏模型列表**：渲染 `form.savedModels`，每行显示模型名 + "激活"单选 + 删除（垃圾桶）按钮。当前 `form.model` 高亮。

修复 Bug 4（`useEffect` 覆盖未保存编辑）：用 `dirtyRef` 标记本地是否有未保存改动，仅在 `!dirty` 时同步 `state.settings`；保存成功后清 dirty。

### Step 4：侧边栏 Header 加模型切换器

**文件**：新建 [src/sidepanel/components/ModelSwitcher.tsx](file:///d:/Dev/code/ai-sidebar-extension/src/sidepanel/components/ModelSwitcher.tsx)；修改 [src/sidepanel/App.tsx](file:///d:/Dev/code/ai-sidebar-extension/src/sidepanel/App.tsx)

`ModelSwitcher` 组件：
- 按钮显示当前 `state.settings.model`（截断 + 下拉箭头）
- 点击展开浮层：
  - `savedModels` 列表，每行点击 → `saveSettings({ ...settings, model: clicked })` 即时切换
  - 当前激活项打勾
  - 每行 hover 出现垃圾桶图标 → 从 `savedModels` 删除（若删的是激活模型，自动切到第一个）
  - 底部"管理模型"链接 → 调用 `onOpenSettings()` 跳到设置页
- `savedModels` 为空时显示"请先在设置中添加模型"
- 点击外部关闭浮层（`useRef` + `mousedown` 监听）

`App.tsx` 的 `Header` 中，把当前标题区替换/并列加入 `<ModelSwitcher onOpenSettings={...} />`。

### Step 5：连接状态修复 + 测试连接按钮

**文件**：[src/background/service-worker.ts](file:///d:/Dev/code/ai-sidebar-extension/src/background/service-worker.ts)

- 改写 `CHECK_STATUS` 处理：根据 `getSettings()` 结果判断 baseUrl/apiKey/model 是否齐备，分别返回 `'ready'` 或 `'unconfigured'`。
- 新增 `TEST_CONNECTION` 处理：调用 `fetchModels(baseUrl, apiKey)`，成功 → 回 `STATUS_UPDATE { status: 'connected' }` + 测试结果；失败 → 回 `STATUS_UPDATE { status: 'error' }` + 错误消息。
- `getSettings()` 内置迁移：若 `settings.model` 非空且不在 `savedModels` 中，自动追加（兼容旧数据）。

**文件**：[src/shared/types.ts](file:///d:/Dev/code/ai-sidebar-extension/src/shared/types.ts)

`ConnectionStatus` 改为 `'unconfigured' | 'ready' | 'connected' | 'error'`（`connected` 表示测试通过）。

**文件**：[src/sidepanel/components/StatusBar.tsx](file:///d:/Dev/code/ai-sidebar-extension/src/sidepanel/components/StatusBar.tsx)

更新 `statusConfig`：unconfigured 灰、ready 蓝、connected 绿、error 红。

**文件**：[src/sidepanel/components/SettingsPanel.tsx](file:///d:/Dev/code/ai-sidebar-extension/src/sidepanel/components/SettingsPanel.tsx)

在 base_url/api_key 下方加"测试连接"按钮 → 发 `TEST_CONNECTION` → 显示结果（绿色"连接正常，可用 N 个模型"或红色错误信息）。

### Step 6：页面悬浮按钮（FAB）快速启动

**文件**：[public/content/content-script.js](file:///d:/Dev/code/ai-sidebar-extension/public/content/content-script.js)

保留现有 `GET_PAGE_CONTEXT` 监听，扩展加入 FAB 注入逻辑（仍为 IIFE 自包含 JS）：

- 创建固定定位按钮（右下角，`z-index: 2147483647`），内嵌 AI 图标 SVG
- 半透明、hover 高亮、可拖动（mousedown + 记录偏移 + mousemove）—— 拖动位置存 `chrome.storage.local`（key: `fab_position`），下次注入时恢复
- 点击（非拖动）→ `chrome.runtime.sendMessage({ type: 'OPEN_SIDEPANEL' })`
- SPA 路由变化时按钮可能被框架移除：用 `MutationObserver` 监听 body 子节点，按钮不在则重新挂回
- chrome:// 等受限页面 content script 不注入，自然没有 FAB（无需特殊处理）

**文件**：[src/background/service-worker.ts](file:///d:/Dev/code/ai-sidebar-extension/src/background/service-worker.ts)

新增 `chrome.runtime.onMessage` 监听器（与现有 port 监听并存）：
```typescript
chrome.runtime.onMessage.addListener((message, sender) => {
  if (message?.type === MessageType.OPEN_SIDEPANEL && sender.tab?.windowId != null) {
    chrome.sidePanel.open({ windowId: sender.tab.windowId });
  }
  return false;
});
```

说明：Chrome 116+ 起，content script 在用户手势内 `sendMessage` 到 background 调 `sidePanel.open()` 是被支持的（手势经消息往返保留）。若实测失效，fallback 是设置 `chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true })` 让工具栏图标点击直接开关侧边栏。

### Step 7：构建 + 文档清理

- `npm run build` 重新构建（dist 会被覆盖）
- [README.md](file:///d:/Dev/code/ai-sidebar-extension/README.md) 仍是 chatglm 旧文案，本次顺手更新为通用 OpenAI 兼容版本（简短即可，非重点）

---

## 涉及文件清单

| 文件 | 改动类型 |
|------|---------|
| [public/manifest.json](file:///d:/Dev/code/ai-sidebar-extension/public/manifest.json) | 加 host_permissions |
| [src/shared/types.ts](file:///d:/Dev/code/ai-sidebar-extension/src/shared/types.ts) | Settings 加 savedModels、MessageType 加 OPEN_SIDEPANEL/TEST_CONNECTION、ConnectionStatus 扩展 |
| [src/shared/constants.ts](file:///d:/Dev/code/ai-sidebar-extension/src/shared/constants.ts) | DEFAULT_SETTINGS 加 savedModels |
| [src/background/service-worker.ts](file:///d:/Dev/code/ai-sidebar-extension/src/background/service-worker.ts) | CHECK_STATUS 重写、TEST_CONNECTION 处理、OPEN_SIDEPANEL 监听、getSettings 迁移 |
| [src/sidepanel/components/SettingsPanel.tsx](file:///d:/Dev/code/ai-sidebar-extension/src/sidepanel/components/SettingsPanel.tsx) | Model 区重写为三段式、修 useEffect dirty、加测试连接按钮 |
| [src/sidepanel/components/ModelSwitcher.tsx](file:///d:/Dev/code/ai-sidebar-extension/src/sidepanel/components/ModelSwitcher.tsx) | 新建 |
| [src/sidepanel/App.tsx](file:///d:/Dev/code/ai-sidebar-extension/src/sidepanel/App.tsx) | Header 集成 ModelSwitcher |
| [src/sidepanel/components/StatusBar.tsx](file:///d:/Dev/code/ai-sidebar-extension/src/sidepanel/components/StatusBar.tsx) | statusConfig 更新 |
| [public/content/content-script.js](file:///d:/Dev/code/ai-sidebar-extension/public/content/content-script.js) | FAB 注入 + 拖动 + 持久化位置 |
| [README.md](file:///d:/Dev/code/ai-sidebar-extension/README.md) | 清理 chatglm 文案 |

---

## 验证步骤（端到端）

1. `npm run build` 成功，无 TS 报错
2. `chrome://extensions/` → 重新加载 dist
3. 打开侧边栏 → 状态栏显示"未配置"（灰）
4. 进设置 → 填 `http://localhost:8080/v1` + api_key → 点"测试连接" → 状态变"已连接"（绿）+ 显示可用模型数
5. 点"拉取模型列表" → 看到模型勾选列表 → 点 `+` 加几个到 savedModels
6. 手动输入 `gpt-4o` + 添加 → 出现在列表
7. 点列表中某项激活 → 关闭设置 → 侧边栏 Header 模型切换器显示该模型
8. 在侧边栏切换器里点其他模型 → 发一条消息 → 看后端日志确认用的是切换后的模型
9. 在切换器里删除一个模型 → 列表更新；删激活模型时自动切到第一个
10. 关闭再重开设置页 → savedModels 仍在（持久化验证）
11. 关闭再重开侧边栏 → 当前激活模型仍在
12. 任意网页右下角看到 FAB → 点击 → 侧边栏打开
13. 拖动 FAB 到其他位置 → 刷新页面 → 位置保留
14. 网页选中文字 → 右键"问 AI" → 侧边栏带上下文打开（回归测试，确保没破坏现有功能）
15. SPA 站点（如掘金）切换路由 → FAB 仍存在

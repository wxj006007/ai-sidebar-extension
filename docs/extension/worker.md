# MV3 后台

从 `src/background/service-worker.ts` 的 `handleMessage` 追踪侧栏请求。消息名和数据类型在 `src/shared/types.ts`，侧栏和独立设置页的端口名分别为 `sidepanel` 和 `options`。设置页共用配置读写、测试连接和获取模型协议，接收配置广播，不绑定网页操作窗口，也不计入侧栏打开状态。

后台用 esbuild 打包为 `dist/background/service-worker.js`，以经典脚本直接注册。扩展安装或重载时通过 `setPanelBehavior({ openPanelOnActionClick: true })` 注册工具栏行为。网页悬浮按钮、划词工具栏和右键菜单在用户手势内调用 `sidePanel.open`。

## 端口协议

网页通过 `GET_PANEL_STATE` 查询所在窗口的侧栏。后台先查同窗口的侧栏端口，重连期间再查浏览器的 `SIDE_PANEL` 上下文。端口初始化和断开时，通过 `PANEL_STATE` 通知该窗口的网页。后台空闲时允许浏览器挂起，网页消息和侧栏连接会唤醒后台。

侧栏在每次连接后先发 `GET_SETTINGS`。后台先回 `SETTINGS_UPDATED`，再投递这个窗口待处理的选区、翻译或总结。后续请求把 `requestId` 放在消息顶层，调用方按端口、消息类型和同一 ID 匹配回执。

| 请求 | 请求体 | 发起端回执 |
| --- | --- | --- |
| `SAVE_SETTINGS` | `SettingsPatch` | `SETTINGS_UPDATED` 带完整设置，或 `SETTINGS_SAVE_ERROR` 带 `message` |
| `TEST_CONNECTION` | `baseUrl`、`apiKey` | `TEST_RESULT` 带 `ok` 和 `modelCount` 或 `error` |
| `FETCH_MODELS` | `baseUrl`、`apiKey` | `MODELS_RESULT` 带 `models` 和可选的 `reasoningLevels` 或 `error` |
| `GET_TAB_CONTEXT` | 空 | `TAB_CONTEXT_RESULT` 带 `PageContext`，缺正文时为 `null` |
| `SEND_MESSAGE` | `text`、可选的 `images` 和 `history` | `RECEIVE_REPLY_CHUNK` 后以 `RECEIVE_REPLY_DONE` 或 `RECEIVE_REPLY_ERROR` 结束 |
| `STOP_GENERATION` | 空，沿用发送时的 ID | 当前生成以 `RECEIVE_REPLY_DONE` 结束，过期 ID 会被忽略 |

## 设置与模型

- `src/shared/settings.ts` 集中处理持久化数据。新增字段时同步 `Settings`、`DEFAULT_SETTINGS` 和 `normalizeSettings`。旧列表按原序号和模型名生成稳定的 UUID，下一次保存时写入。当前模型优先按 `uid` 定位，旧模型名按同名列表中的第一项迁移。
- `resolveModelConfig` 逐项解析模型专用地址和 Key，空字段继承全局值。上游使用 `modelId`。`isReady` 要求真实模型名、Key 和 HTTP(S) 地址。测试和拉取从表单取得完整草稿，调用 `GET /models`，空 Key 会省略鉴权头。
- 设置写入统一经过 `saveSettings` 队列。每次读最新值、合并改动并等待 `chrome.storage.local.set` 成功，再确认并向其他已初始化的面板广播无 ID 的更新。切换强度时发送 `{ modelEffort: { uid, effort } }`，后台按最新列表校验并更新该实例。切换模型只发 `{ model: uid }`。数组字段整体替换，同时修改同一字段以最后落盘的值为准。隐藏站点也经过此队列。

模型目录读取 reasoning_levels 字符串数组和 supported_reasoning_levels 对象数组，按完整模型 ID 关联档位。旧模型缺少档位和选择时沿用服务端默认。请求聊天接口时只为显式选择了强度的模型发送 reasoning_effort。

## 生成与网页

`src/background/openai.ts` 组装 `POST /chat/completions`，解析 JSON 或逐行读取 SSE。每次推送的 `content` 和 `reasoning` 都是当前累计值，侧栏用它们替换原消息。流末尾会处理残余行。HTTP 错误、流内错误和空响应都走错误回执。每个端口独立管理当前请求。主动停止或新消息替换旧请求时保留已生成内容，端口断开会中止所属请求。

`runPageAction` 在手势内调用 `chrome.sidePanel.open`，随后通过 `src/background/page-context.ts` 采集网页。端口按扩展文档所属窗口绑定。每个窗口按触发顺序暂存未投递操作，采集完成且面板就绪后依次投递。右键总结在受限页面仍会通知侧栏，由侧栏检查 `context.text` 并提示。

## 验证

运行 `node --test tests/worker*.test.mjs`。设置测试直接导入共享模块，端口测试使用现有 esbuild 在内存打包 worker，模拟 Chrome API 和网络请求。

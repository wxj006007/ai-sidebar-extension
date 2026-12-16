# 网页上下文

## 从网页到消息

1. 右键菜单与选区工具条共用 `src/background/service-worker.ts` 的 `runPageAction`。它在用户手势内打开侧栏，再采集并按窗口投递。侧栏内的附页和总结通过 `GET_TAB_CONTEXT` 读取所属窗口的活动标签页。详见[后台协议](worker.md)。
2. `src/background/page-context.ts` 的 `collectPageContext` 取得标签页标题和 URL，向内容脚本发送 `GET_PAGE_CONTEXT`。`public/content/content-script.js` 的 `getPageContext` 返回选区、正文和图片地址。正文优先取 `article`、`main` 或 `[role="main"]`，最后取 `body`，清理后截取前 32,000 字符。后台合并右键图片与选区图片，去重并压缩为 JPEG，最多 4 张。
3. `src/sidepanel/context/ChatContext.tsx` 将每次「问 AI」的选区按顺序追加到当前草稿，按注释编号保留各自的来源和图片，或触发翻译和总结。受限页面可能只有标题和 URL，附页和总结都要求 `context.text` 有正文。
4. 发送时，`src/sidepanel/context/compose.ts` 的 `compose` 把工具指令和输入交给 `src/shared/context-format.ts` 的 `buildUserContent`。消息 `content` 保存当时的网页快照，后续历史和重试复用这份内容。

## 正文范围

明确附加当前页或总结网页时，`attachFullPage` 优先，完整正文和已有选区一并保留。普通选区提问和选区翻译遵循 `pageContextMode`。

| 设置 | 发送范围 |
| --- | --- |
| `selection` | 仅选区 |
| `window` | 选区和首次匹配位置前后各 2,000 字符，定位失败时仅发送选区 |
| `full` | 选区和完整正文 |

## 维护与验证

- 内容脚本独立加载。修改采集上限时，同步 `src/shared/constants.ts` 中的 `PAGE_TEXT_MAX_LENGTH` 和 `MAX_SELECTION_IMAGES`。保持 `normalizeText` 和 `normalizeWhitespace` 的空白规则一致，确保选区可定位。
- 调整正文范围时，修改 `buildUserContent`。新增模式需同步 `PageContextMode`、偏好设置和 `src/shared/settings.ts` 的 `normalizeSettings`。若改动问题标记，同步更新 `splitPrompt`，并兼容旧消息的编辑和重试。
- 运行 `node --test tests/context.test.mjs tests/worker*.test.mjs` 检查正文范围、窗口路由及受限页面。

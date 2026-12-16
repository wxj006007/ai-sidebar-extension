# 侧栏对话

## 入口

- `src/sidepanel/App.tsx` 管理对话、历史和设置。齿轮通过 Chrome 打开独立设置页，连接及管理模型的快捷入口使用内嵌设置。对话线程在用户靠近底部时自动跟随回复，向上阅读时可点击「回到最新消息」。
- `components/ChatInput.tsx` 处理 Enter、输入法合成、附件、模型切换和快捷工具。草稿在面板打开期间按会话保留。重复划词点「问 AI」可依次添加注释，移除单条后自动重新编号。可同时附加一份网页正文。图片和网页图片合计最多 4 张。
- `context/compose.ts` 处理工具选项、上游指令、展示文本和历史窗口。网页内容在发送时固化。编辑问题或重新生成会从相关用户消息开始用新一轮问答替换后续消息。
- `components/ChatMessage.tsx` 展示 Markdown、思考过程、图片和错误。代码高亮按需加载，所有代码块都可以复制。

## 状态和存储

`context/ChatContext.tsx` 连接端口并协调发送，`chat-state.ts` 更新会话。发送时先把请求 ID 与目标会话记入状态，第一字到达前也能停止。中间分片留在同一条临时回复，结束后合入历史。切换对话后，回复仍写入发送时的会话。

`platform.ts` 将会话写入 `chrome.storage.local`。多个面板提交历史时按变更的会话合并，并通过 Web Locks 串行化写入。两个面板修改同一对话时使用最后一次提交。`preview.ts` 为内置浏览器提供开发夹具。

界面颜色变量和浅暗配色在 `styles/index.css`，输入区和正文样式分别在 `styles/composer.css` 和 `styles/messages.css`。

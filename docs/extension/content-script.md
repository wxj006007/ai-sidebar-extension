# 网页入口

`public/content/content-script.js` 是 MV3 在 `document_idle` 注入的独立脚本。悬浮按钮和划词工具栏只挂载到顶层网页，各自使用闭合的 Shadow DOM。正文与图片采集见[网页上下文](./page-context.md)。

## 悬浮按钮

脚本从 `chrome.storage.local` 读取设置并订阅变化。只有 `showFab` 开启、当前域名未在 `hiddenFabSites` 中、本页未临时关闭且当前窗口侧栏收起时才挂载按钮。页面加载、重新可见或从往返缓存恢复时，通过 `GET_PANEL_STATE` 查询当前窗口。旧版遗留的 `side_panel_open` 标记已停用。网页替换 `body` 时由 `MutationObserver` 恢复挂载。

按钮尺寸为 32 × 32 像素，右侧与网页可视区域边缘齐平。点击按钮发送 `OPEN_SIDEPANEL`。纵向拖动超过 5 像素时，松手后将按钮中心相对视口高度的比例写入 `fab_top_ratio`，各标签页据此同步。悬停或用 Tab 聚焦会在图标上方显示关闭按钮，点击后仅在当前文档内隐藏，刷新或新开标签页会重新显示。需要永久隐藏时，在「使用偏好」中添加域名。图标使用 `chrome.runtime.getURL('icons/icon48.png')`，资源声明位于 `public/manifest.json`。

## 划词工具栏

`showSelectionToolbar` 单独控制划词工具栏。两个开关在旧设置中均默认开启。指针松开或键盘改变选区后，脚本检查选区位置和编辑状态，在普通网页文字附近显示工具栏。输入框和可编辑区域内的选择会被跳过。

「问 AI」和「翻译」分别发送 `ASK_SELECTION` 和 `TRANSLATE_SELECTION`，复制由网页脚本完成。工具栏内的指针操作保留原选区。键盘聚焦后可用左右键切换按钮，Enter 或空格执行，Esc 关闭。

验证时可在同一网站的两个标签页拖动按钮、隐藏并从设置恢复，再切换两个开关。分别在正文和文本框中划词，确认仅正文出现工具栏，点击提问后工具栏保持收起。

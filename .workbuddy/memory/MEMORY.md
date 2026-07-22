# 项目长期约定

## 项目定位（2026-07-23 用户明确）
- 不是「把网页版 AI 搬到侧边栏」的简单壳，而是**带点 agent 性质的项目**
- 核心特征：系统主动组织上下文与指令（预设技能 = prompt 模板 + 自动装配上下文），而非被动转发
- roadmap 方向：预设技能（总结页面/翻译/解释）、@引用多标签页、截图问答、页面内操作

## 上下文策略共识（2026-07-23 讨论结论，推翻了原「智能默认三档」）
- **选中片段反而更需要上下文**：选中文字多是指代性片段（"它""这段话"），答案常在片段之外
- **未选中反而可能不需要上下文**：可能只是把侧边栏当通用对话框
- 选中 → 自动附加「片段 + 前后文窗口」（默认），设置可切换 窗口/全文标注/仅片段
- 未选中 → 默认不带页面内容，输入卡片提供「附加当前页」chip（Tabbit @引用轻量版）
- 「总结当前页」一键技能：完整正文 + 内置总结 prompt
- 位置感知方案：prompt 结构明确标注选中片段 + 上下文仅供背景理解

## Git 策略（2026-07-22 起生效）
- 每开发完成一个功能立即提交一个 commit，不等批量
- commit message 用中文，格式「类型：主题」+ 要点列表（类型如：功能/修复/重构/界面）
- 新策略前的零散提交已压缩为总 commit

## 项目结构要点
- content script 是 `public/content/content-script.js`（纯 JS IIFE，不经 TS 编译）；PAGE_TEXT_MAX_LENGTH、SETTINGS_KEY 等常量与 `src/shared/constants.ts` 手动保持同步
- FAB 用 closed shadow DOM 隔离样式；`side_panel_open` storage key 联动 sidepanel 开合显隐
- 构建：`npm run build`（tsc -b && vite build），输出 dist/，manifest 在 public/ 下直接拷贝
- 数据迁移统一在 background `getSettings()` 中做（savedModels 字符串→对象、includePageText→pageContextMode、hiddenFabSites 补空数组）

## 用户协作偏好
- 重视 UI/UX 细节，希望以资深 UI 设计师 + 产品经理 + 资深工程师三个视角做设计决策
- 重大设计决策喜欢先讨论再实施（讨论阶段不要动代码）
- 设置页的修改遵循「编辑→保存设置」统一 dirty 流程；即时生效型操作（如恢复悬浮窗站点）需同步 setForm 防止未保存表单回写覆盖

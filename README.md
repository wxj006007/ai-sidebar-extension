# AI Sidebar - Chrome Extension

在Chrome侧边栏中与智谱清言对话的浏览器扩展。

## 功能特性

- 在侧边栏直接与智谱清言对话
- 支持Markdown渲染和代码高亮
- 多对话管理
- 对话历史持久化
- 流式输出显示

## 开发环境

### 安装依赖

```bash
npm install
```

### 开发模式

```bash
npm run dev
```

### 构建

```bash
npm run build
```

## 在Chrome中加载扩展

1. 打开Chrome浏览器，地址栏输入 `chrome://extensions/`
2. 右上角打开 **「开发者模式」** 开关
3. 点击左上角 **「加载已解压的扩展程序」** 按钮
4. 选择项目的构建输出目录 `D:\Dev\ai-sidebar-extension\dist`
5. 扩展会出现在扩展列表中，工具栏会出现扩展图标

## 使用方法

1. 先打开 [智谱清言](https://chatglm.cn) 并登录账号
2. 点击扩展图标打开侧边栏
3. 在侧边栏输入框中输入消息并发送
4. AI回复会自动显示在侧边栏中

## 项目结构

```
ai-sidebar-extension/
├── public/
│   ├── manifest.json      # Chrome扩展配置
│   └── icons/             # 扩展图标
├── src/
│   ├── background/        # Background Service Worker
│   ├── content/           # Content Script (注入到智谱清言)
│   ├── sidepanel/         # 侧边栏UI (React)
│   └── shared/            # 共享类型和工具
├── dist/                  # 构建输出
└── package.json
```

## 注意事项

- 需要先登录智谱清言才能使用
- 如果智谱清言更新了网页结构，可能需要更新Content Script中的DOM选择器
- 开发时修改代码后需要在 `chrome://extensions/` 页面点击刷新按钮重新加载扩展

## 技术栈

- React 18 + TypeScript
- Vite 构建工具
- Tailwind CSS 样式
- Chrome Extension Manifest V3

import type { Settings } from './types';

export const STORAGE_KEYS = {
  CONVERSATIONS: 'ai_sidebar_conversations',
  CURRENT_CONVERSATION: 'ai_sidebar_current_conversation',
  SETTINGS: 'ai_sidebar_settings',
} as const;

export const DEFAULT_CONVERSATION_TITLE = '新对话';

export const DEFAULT_SETTINGS: Settings = {
  baseUrl: '',
  apiKey: '',
  model: '',
  pageContextMode: 'window',
  savedModels: [],
  hiddenFabSites: [],
  theme: 'system',
  showFab: true,
  showSelectionToolbar: true,
};

export const CONTEXT_MENU_ID = 'ask-ai';
export const CONTEXT_MENU_SUMMARIZE_ID = 'summarize-page';

/**
 * 页面正文提取的上限保护（字符）。
 * 不是目标长度，而是防止异常超大页面撑爆请求的兜底；
 * 正常文章远低于此值，全文都会发送。
 */
export const PAGE_TEXT_MAX_LENGTH = 32000;

/** 单条消息最多携带的图片数（粘贴 + 网页选中合并计算） */
export const MAX_IMAGES_PER_MESSAGE = 4;
/** 选中网页内容时最多提取的图片数（content script 需手动同步此值） */
export const MAX_SELECTION_IMAGES = 4;
/** 原始图片体积上限（超出拒绝处理，避免解码卡死） */
export const MAX_IMAGE_FILE_SIZE = 20 * 1024 * 1024;
/** 图片压缩：长边上限（视觉模型推荐分辨率内，兼顾 base64 体积） */
export const IMAGE_MAX_DIMENSION = 1280;
/** 图片压缩：JPEG 质量 */
export const IMAGE_JPEG_QUALITY = 0.85;

export const SYSTEM_PROMPT =
  '你是一个有用的 AI 助手。用户可能会提供网页上下文（标题、URL、用户在页面中选中的片段、片段上下文或页面正文）以及图片。' +
  '当用户的问题针对选中片段时，片段上下文/页面正文仅供理解背景，请围绕片段本身回答；' +
  '当用户附带图片时，请结合图片内容回答。';

/**
 * 对话历史滑动窗口：始终保留首轮问答（通常携带网页上下文），
 * 另加最近 N 条消息，防止长对话 token 无限膨胀。
 */
export const HISTORY_RECENT_MESSAGES = 18;

/** 「总结当前页」技能的内置 prompt */
export const SUMMARIZE_PAGE_PROMPT =
  '请总结这个页面的核心内容。要求：\n' +
  '1. 先用一句话说明这是什么类型的页面（文章/文档/商品/讨论等）及其主题；\n' +
  '2. 用 3-5 个要点概括核心内容，保留关键数据与结论；\n' +
  '3. 如页面有明显立场或用途（推广、教程、新闻等），简要指出；\n' +
  '4. 使用中文回答。';

/**
 * 「翻译选中内容」技能的内置 prompt。
 * 格式约定（词典式 / 译文式二分）与 Sider 翻译结果对齐：
 * 短词给词典卡片，长文给译文 + 难点解释。
 */
export const TRANSLATE_SELECTION_PROMPT =
  '请翻译用户在网页中选中的内容。要求：\n' +
  '1. 自动识别语言：中文内容译成英文，其他语言内容译成中文；\n' +
  '2. 选中内容是单词或短语（不超过 3 个词）时，按词典格式输出：\n' +
  '   - 第一行：加粗的原词 + 音标（英文词）或拼音（中文词）；\n' +
  '   - 若提供了片段上下文，用一句话说明该词在当前语境下的含义；\n' +
  '   - 然后分行列出词性与对应释义；\n' +
  '   - 最后给 1-2 个双语例句（例句 + 对应翻译）；\n' +
  '3. 选中内容是句子或段落时：先输出加粗的译文；如有难点词汇或表达，再用 1-3 个要点简要解释；\n' +
  '4. 结合片段上下文选择最贴切的译法，一词多义时以当前语境为准；\n' +
  '5. 说明性文字使用中文，整体用 Markdown 排版。';

import { Settings } from './types';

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
};

export const CONTEXT_MENU_ID = 'ask-ai';
export const CONTEXT_MENU_SUMMARIZE_ID = 'summarize-page';

/**
 * 页面正文提取的上限保护（字符）。
 * 不是目标长度，而是防止异常超大页面撑爆请求的兜底；
 * 正常文章远低于此值，全文都会发送。
 */
export const PAGE_TEXT_MAX_LENGTH = 32000;

export const SYSTEM_PROMPT =
  '你是一个有用的 AI 助手。用户可能会提供网页上下文（标题、URL、用户在页面中选中的片段、片段上下文或页面正文）。' +
  '当用户的问题针对选中片段时，片段上下文/页面正文仅供理解背景，请围绕片段本身回答。';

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

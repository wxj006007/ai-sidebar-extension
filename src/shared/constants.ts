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
  pageContextMode: 'selection',
  savedModels: [],
  hiddenFabSites: [],
};

export const CONTEXT_MENU_ID = 'ask-ai';

/**
 * 页面正文提取的上限保护（字符）。
 * 不是目标长度，而是防止异常超大页面撑爆请求的兜底；
 * 正常文章远低于此值，全文都会发送。
 */
export const PAGE_TEXT_MAX_LENGTH = 32000;

export const SYSTEM_PROMPT =
  '你是一个有用的 AI 助手。用户可能会提供网页上下文（标题、URL、选中内容、页面正文），请基于上下文回答用户的问题。';

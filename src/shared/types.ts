export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: number;
  isStreaming?: boolean;
}

export interface Conversation {
  id: string;
  title: string;
  messages: ChatMessage[];
  createdAt: number;
  updatedAt: number;
}

export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'error';
export type GenerationStatus = 'idle' | 'generating' | 'stopping';

/** 网页上下文：右键"问 AI"时采集，随消息一起发给后端 */
export interface PageContext {
  selection: string;   // 选中文本
  title: string;       // 页面标题
  url: string;         // 页面 URL
  text?: string;       // 页面正文摘要（受 includePageText 开关控制）
}

/** API 配置 */
export interface Settings {
  baseUrl: string;
  apiKey: string;
  model: string;
  includePageText: boolean;  // 是否附带页面正文摘要
}

/** 历史消息（发给后端拼 OpenAI messages 用） */
export interface HistoryEntry {
  role: 'user' | 'assistant';
  content: string;
}

// Message types for Chrome extension messaging
export interface ExtensionMessage {
  type: MessageType;
  payload?: any;
}

export enum MessageType {
  // Side Panel -> Background
  SEND_MESSAGE = 'SEND_MESSAGE',          // payload: { text, context?, history? }
  STOP_GENERATION = 'STOP_GENERATION',
  CHECK_STATUS = 'CHECK_STATUS',
  GET_SETTINGS = 'GET_SETTINGS',
  SAVE_SETTINGS = 'SAVE_SETTINGS',        // payload: Settings
  FETCH_MODELS = 'FETCH_MODELS',          // payload: { baseUrl, apiKey }

  // Background -> Side Panel
  RECEIVE_REPLY_CHUNK = 'RECEIVE_REPLY_CHUNK',    // payload: { content, done }
  RECEIVE_REPLY_DONE = 'RECEIVE_REPLY_DONE',      // payload: { content }
  RECEIVE_REPLY_ERROR = 'RECEIVE_REPLY_ERROR',    // payload: { message }
  STATUS_UPDATE = 'STATUS_UPDATE',
  SETTINGS_UPDATED = 'SETTINGS_UPDATED',          // payload: Settings
  MODELS_RESULT = 'MODELS_RESULT',                // payload: { models?, error? }
  ASK_WITH_SELECTION = 'ASK_WITH_SELECTION',      // payload: PageContext（右键触发，预填上下文）

  // Background -> Content Script
  GET_PAGE_CONTEXT = 'GET_PAGE_CONTEXT',

  // Content Script -> Background
  PAGE_CONTEXT_RESULT = 'PAGE_CONTEXT_RESULT',    // payload: PageContext

  // Internal
  PING = 'PING',
  PONG = 'PONG',
}

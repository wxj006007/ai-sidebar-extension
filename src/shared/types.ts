export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;           // 实际发给 API 的完整内容（用户消息含已拼接的网页上下文）
  displayContent?: string;   // 气泡展示用原文（仅当与 content 不同时存在）
  images?: string[];         // 附带的图片（data URL），用于气泡展示与多轮历史重发
  reasoning?: string;        // 模型思考过程（reasoning_content 或  标签提取）
  timestamp: number;
  isStreaming?: boolean;
  stopped?: boolean;
  error?: string;
  modelLabel?: string;
  sources?: Pick<PageContext, 'title' | 'url' | 'selection' | 'attachFullPage'>[];
  source?: { title: string; url: string };
}

export interface Conversation {
  id: string;
  title: string;
  messages: ChatMessage[];
  createdAt: number;
  updatedAt: number;
  pinned?: boolean;
}

export type ConnectionStatus =
  | 'unconfigured'   // 配置未填齐
  | 'ready'          // 配置已填齐，但未验证可达
  | 'connected'      // 测试通过 / 最近一次请求成功
  | 'error';         // 测试或最近一次请求失败
export type GenerationStatus = 'idle' | 'generating' | 'stopping';

/** 网页上下文：右键"问 AI"或「附加当前页」时采集，随消息一起发给后端 */
export interface PageContext {
  selection: string;   // 选中文本（已归一化空白，便于在正文中定位）
  title: string;       // 页面标题
  url: string;         // 页面 URL
  text?: string;       // 智能提取的页面正文
  images?: string[];   // 选中区域内的图片 / 右键目标图片（background 已压缩为 data URL）
  attachFullPage?: boolean; // 显式附加整页（「附加当前页」/「总结当前页」），无视 pageContextMode 发全文
}

/** 选中片段时的上下文附带模式 */
export type PageContextMode =
  | 'window'     // 片段 + 前后文窗口（默认，兼顾上下文与 token）
  | 'full'       // 片段 + 完整正文（长页面 token 消耗大）
  | 'selection'; // 仅选中片段（最省 token，指代类问题可能答不准）

/**
 * 已添加的模型：支持别名、独立的 base_url 和 api_key。
 * uid 为内部唯一标识（uuid），用于列表 key、编辑/删除/激活定位；
 * id 是发给上游 API 的模型名，允许重复——不同网关或同一网关不同分组可能使用同名模型。
 */
export interface SavedModel {
  uid: string;         // 内部唯一标识（uuid，持久化）
  id: string;          // 模型 ID（API 调用使用的模型名，不保证唯一）
  reasoningLevels?: string[]; // 网关声明的可选档位，空数组表示没有可选档位
  reasoningEffort?: string;   // 未选择时使用服务端默认值
  alias?: string;      // 用户自定义显示名（UI 展示优先于 id）
  baseUrl?: string;    // 该模型专用的 base_url（为空则使用全局 baseUrl）
  apiKey?: string;     // 该模型专用的 API Key（为空则使用全局 apiKey）
}

/** API 配置 */
export interface Settings {
  theme: 'system' | 'light' | 'dark';
  showFab: boolean;
  showSelectionToolbar: boolean;
  baseUrl: string;            // 全局默认 base_url
  apiKey: string;             // 全局默认 apiKey
  model: string;              // 当前激活模型的 uid（应为 savedModels 之一，或空）
  pageContextMode: PageContextMode; // 右键问 AI 时附带的页面上下文范围
  savedModels: SavedModel[];  // 用户收藏的模型列表（持久化、可编辑、可删）
  hiddenFabSites: string[];   // 使用偏好中永久隐藏悬浮按钮的 hostname 列表
}

export type SettingsPatch = Partial<Settings> & {
  modelEffort?: { uid: string; effort: string };
};

export interface ModelCatalog {
  models: string[];
  reasoningLevels?: Record<string, string[]>;
}

/** 历史消息（发给后端拼 OpenAI messages 用） */
export interface HistoryEntry {
  role: 'user' | 'assistant';
  content: string;
  images?: string[];   // 该轮携带的图片（data URL），随历史重发供视觉模型回看
}

// Message types for Chrome extension messaging
export interface ExtensionMessage {
  type: MessageType;
  requestId?: string;
  payload?: any;
}

export enum MessageType {
  // Side Panel -> Background
  SEND_MESSAGE = 'SEND_MESSAGE',          // payload: { text, images?, history? }（text 已含拼接的网页上下文）
  STOP_GENERATION = 'STOP_GENERATION',
  CHECK_STATUS = 'CHECK_STATUS',
  GET_SETTINGS = 'GET_SETTINGS',
  SAVE_SETTINGS = 'SAVE_SETTINGS',        // payload: SettingsPatch
  FETCH_MODELS = 'FETCH_MODELS',          // payload: { baseUrl, apiKey }
  TEST_CONNECTION = 'TEST_CONNECTION',    // payload: { baseUrl, apiKey }
  GET_TAB_CONTEXT = 'GET_TAB_CONTEXT',    // 「附加当前页」：取当前标签页上下文

  // Background -> Side Panel
  RECEIVE_REPLY_CHUNK = 'RECEIVE_REPLY_CHUNK',    // payload: { content, done }
  RECEIVE_REPLY_DONE = 'RECEIVE_REPLY_DONE',      // payload: { content }
  RECEIVE_REPLY_ERROR = 'RECEIVE_REPLY_ERROR',    // payload: { message }
  STATUS_UPDATE = 'STATUS_UPDATE',
  SETTINGS_UPDATED = 'SETTINGS_UPDATED',          // payload: Settings
  SETTINGS_SAVE_ERROR = 'SETTINGS_SAVE_ERROR',    // payload: { message }（保存失败，如存储配额超限）
  MODELS_RESULT = 'MODELS_RESULT',                // payload: ModelCatalog 或 { error }
  TEST_RESULT = 'TEST_RESULT',                    // payload: { ok, error?, modelCount? }（仅连通性结果，不回传列表）
  ASK_WITH_SELECTION = 'ASK_WITH_SELECTION',      // payload: PageContext（右键触发，预填上下文）
  TAB_CONTEXT_RESULT = 'TAB_CONTEXT_RESULT',      // payload: PageContext（「附加当前页」结果）
  SUMMARIZE_PAGE = 'SUMMARIZE_PAGE',              // payload: PageContext（右键「总结当前页」，触发技能）
  TRANSLATE_TEXT = 'TRANSLATE_TEXT',              // payload: PageContext（浮窗「翻译」，触发技能）

  // Background -> Content Script
  GET_PAGE_CONTEXT = 'GET_PAGE_CONTEXT',
  PANEL_STATE = 'PANEL_STATE',

  // Content Script -> Background
  PAGE_CONTEXT_RESULT = 'PAGE_CONTEXT_RESULT',    // payload: PageContext
  OPEN_SIDEPANEL = 'OPEN_SIDEPANEL',              // FAB 点击触发
  GET_PANEL_STATE = 'GET_PANEL_STATE',
  ASK_SELECTION = 'ASK_SELECTION',                // 选中浮窗「问 AI」，payload: { selection }
  TRANSLATE_SELECTION = 'TRANSLATE_SELECTION',    // 选中浮窗「翻译」，payload: { selection }

  // Internal
  PING = 'PING',
  PONG = 'PONG',
}

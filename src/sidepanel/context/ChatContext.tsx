import React, { createContext, useContext, useReducer, useEffect, useRef, useCallback } from 'react';
import { v4 as uuidv4 } from 'uuid';
import {
  ChatMessage,
  Conversation,
  ConnectionStatus,
  GenerationStatus,
  MessageType,
  Settings,
  PageContext,
  HistoryEntry,
  ExtensionMessage,
} from '../../shared/types';
import { STORAGE_KEYS, DEFAULT_SETTINGS, SUMMARIZE_PAGE_PROMPT, TRANSLATE_SELECTION_PROMPT, HISTORY_RECENT_MESSAGES, MAX_IMAGES_PER_MESSAGE } from '../../shared/constants';
import { buildUserContent } from '../../shared/context-format';

interface ChatState {
  conversations: Conversation[];
  currentConversationId: string | null;
  connectionStatus: ConnectionStatus;
  generationStatus: GenerationStatus;
  settings: Settings;
  pendingContext: PageContext | null;
  /** 回滚用户消息后恢复到输入框的原文（一次性，ChatInput 消费后清除） */
  restoredInput: string | null;
  /** 回滚用户消息后恢复到输入框的图片（一次性，随 restoredInput 一起消费） */
  restoredImages: string[] | null;
}

type ChatAction =
  | { type: 'ADD_MESSAGE'; conversationId: string; message: ChatMessage }
  | { type: 'UPDATE_MESSAGE'; conversationId: string; messageId: string; content: string; reasoning?: string }
  | { type: 'SET_STREAMING'; conversationId: string; messageId: string; isStreaming: boolean }
  | { type: 'CREATE_CONVERSATION'; conversation: Conversation }
  | { type: 'SWITCH_CONVERSATION'; conversationId: string }
  | { type: 'DELETE_CONVERSATION'; conversationId: string }
  | { type: 'CLEAR_CONVERSATION'; conversationId: string }
  | { type: 'RENAME_CONVERSATION'; conversationId: string; title: string }
  | { type: 'SET_CONNECTION_STATUS'; status: ConnectionStatus }
  | { type: 'SET_GENERATION_STATUS'; status: GenerationStatus }
  | { type: 'SET_SETTINGS'; settings: Settings }
  | { type: 'SET_PENDING_CONTEXT'; context: PageContext | null }
  | { type: 'ROLLBACK_MESSAGES'; conversationId: string; messageId: string }
  | { type: 'SET_RESTORED_INPUT'; text: string | null; images?: string[] | null }
  | { type: 'LOAD_STATE'; state: Partial<ChatState> }
  | { type: 'MERGE_LOADED_CONVERSATIONS'; conversations: Conversation[] };

const initialState: ChatState = {
  conversations: [],
  currentConversationId: null,
  connectionStatus: 'unconfigured',
  generationStatus: 'idle',
  settings: DEFAULT_SETTINGS,
  pendingContext: null,
  restoredInput: null,
  restoredImages: null,
};

function chatReducer(state: ChatState, action: ChatAction): ChatState {
  switch (action.type) {
    case 'ADD_MESSAGE': {
      const idx = state.conversations.findIndex((c) => c.id === action.conversationId);
      if (idx === -1) return state;
      const updated = [...state.conversations];
      updated[idx] = {
        ...updated[idx],
        messages: [...updated[idx].messages, action.message],
        updatedAt: Date.now(),
      };
      return { ...state, conversations: updated };
    }

    case 'UPDATE_MESSAGE': {
      const idx = state.conversations.findIndex((c) => c.id === action.conversationId);
      if (idx === -1) return state;
      const updated = [...state.conversations];
      const conv = { ...updated[idx] };
      conv.messages = conv.messages.map((m) =>
        m.id === action.messageId
          ? {
              ...m,
              content: action.content,
              ...(action.reasoning !== undefined ? { reasoning: action.reasoning } : {}),
            }
          : m
      );
      updated[idx] = conv;
      return { ...state, conversations: updated };
    }

    case 'SET_STREAMING': {
      const idx = state.conversations.findIndex((c) => c.id === action.conversationId);
      if (idx === -1) return state;
      const updated = [...state.conversations];
      const conv = { ...updated[idx] };
      conv.messages = conv.messages.map((m) =>
        m.id === action.messageId ? { ...m, isStreaming: action.isStreaming } : m
      );
      updated[idx] = conv;
      return { ...state, conversations: updated };
    }

    case 'CREATE_CONVERSATION':
      return {
        ...state,
        conversations: [action.conversation, ...state.conversations],
        currentConversationId: action.conversation.id,
      };

    case 'SWITCH_CONVERSATION':
      return { ...state, currentConversationId: action.conversationId };

    case 'DELETE_CONVERSATION': {
      const filtered = state.conversations.filter((c) => c.id !== action.conversationId);
      const newCurrentId =
        state.currentConversationId === action.conversationId
          ? filtered[0]?.id || null
          : state.currentConversationId;
      return { ...state, conversations: filtered, currentConversationId: newCurrentId };
    }

    case 'CLEAR_CONVERSATION':
      return {
        ...state,
        conversations: state.conversations.map((c) =>
          c.id === action.conversationId ? { ...c, messages: [], updatedAt: Date.now() } : c
        ),
      };

    case 'RENAME_CONVERSATION':
      return {
        ...state,
        conversations: state.conversations.map((c) =>
          c.id === action.conversationId ? { ...c, title: action.title } : c
        ),
      };

    case 'SET_CONNECTION_STATUS':
      return { ...state, connectionStatus: action.status };

    case 'SET_GENERATION_STATUS':
      return { ...state, generationStatus: action.status };

    case 'SET_SETTINGS':
      return { ...state, settings: action.settings };

    case 'SET_PENDING_CONTEXT':
      return { ...state, pendingContext: action.context };

    case 'ROLLBACK_MESSAGES': {
      // 回滚：删除目标消息及其后的所有消息（返回该消息之前的状态）
      const idx = state.conversations.findIndex((c) => c.id === action.conversationId);
      if (idx === -1) return state;
      const conv = state.conversations[idx];
      const msgIdx = conv.messages.findIndex((m) => m.id === action.messageId);
      if (msgIdx === -1) return state;
      const updated = [...state.conversations];
      updated[idx] = {
        ...conv,
        messages: conv.messages.slice(0, msgIdx),
        updatedAt: Date.now(),
      };
      return { ...state, conversations: updated };
    }

    case 'SET_RESTORED_INPUT':
      return {
        ...state,
        restoredInput: action.text,
        restoredImages: action.images ?? null,
      };

    case 'LOAD_STATE':
      return { ...state, ...action.state };

    case 'MERGE_LOADED_CONVERSATIONS': {
      // 加载期间已有本地活动（如右键总结触发的会话），去重后追加而非覆盖
      const existingIds = new Set(state.conversations.map((c) => c.id));
      const merged = [
        ...state.conversations,
        ...action.conversations.filter((c) => !existingIds.has(c.id)),
      ];
      return { ...state, conversations: merged };
    }

    default:
      return state;
  }
}

interface ChatContextValue {
  state: ChatState;
  dispatch: React.Dispatch<ChatAction>;
  sendMessage: (text: string, images?: string[]) => void;
  stopGeneration: () => void;
  createNewConversation: () => void;
  clearPendingContext: () => void;
  removeContextImage: (index: number) => void;
  rollbackToMessage: (messageId: string) => void;
  clearRestoredInput: () => void;
  attachCurrentPage: () => Promise<boolean>;
  summarizeCurrentPage: () => Promise<void>;
  saveSettings: (settings: Settings) => Promise<{ ok: boolean; error?: string }>;
  fetchModels: (baseUrl: string, apiKey: string) => Promise<{ models?: string[]; error?: string }>;
  testConnection: (baseUrl: string, apiKey: string) => Promise<{ ok: boolean; error?: string; modelCount?: number }>;
  currentConversation: Conversation | null;
  isConfigured: boolean;
}

const ChatContext = createContext<ChatContextValue | null>(null);

export function ChatProvider({ children }: { children: React.ReactNode }) {
  const [state, dispatch] = useReducer(chatReducer, initialState);
  const portRef = useRef<chrome.runtime.Port | null>(null);
  const reconnectRef = useRef<() => void>(() => {});
  const currentAssistantMessageIdRef = useRef<string | null>(null);
  const currentConversationIdRef = useRef<string | null>(null);

  const currentConversation =
    state.conversations.find((c) => c.id === state.currentConversationId) || null;

  useEffect(() => {
    currentConversationIdRef.current = state.currentConversationId;
  }, [state.currentConversationId]);

  /** 技能触发入口（ref 供 port 消息回调使用，避免闭包过期） */
  const runSummarizePageRef = useRef<(context: PageContext) => void>(() => {});
  const runTranslateSelectionRef = useRef<(context: PageContext) => void>(() => {});
  /** 最新 state 的引用，供异步回调（storage 加载）判断加载期间的本地活动 */
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);
  /** storage 首次加载完成前禁止持久化，避免 mount 空态覆盖已存数据 */
  const loadedRef = useRef(false);

  // 加载历史对话
  useEffect(() => {
    chrome.storage.local.get(
      [STORAGE_KEYS.CONVERSATIONS, STORAGE_KEYS.CURRENT_CONVERSATION],
      (result: { [key: string]: any }) => {
        const conversations: Conversation[] = result[STORAGE_KEYS.CONVERSATIONS] || [];
        const currentId: string | null = result[STORAGE_KEYS.CURRENT_CONVERSATION] || null;
        // 竞态防护：加载期间已有本地活动（如右键总结新建的会话与消息），
        // storage 历史只能合并追加，不能覆盖
        if (stateRef.current.conversations.length > 0) {
          if (conversations.length > 0) {
            dispatch({ type: 'MERGE_LOADED_CONVERSATIONS', conversations });
          }
          loadedRef.current = true;
          return;
        }
        if (conversations.length > 0) {
          dispatch({
            type: 'LOAD_STATE',
            state: { conversations, currentConversationId: currentId || conversations[0].id },
          });
        } else {
          createNewConversation();
        }
        loadedRef.current = true;
      }
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 持久化对话（清理非当前的空对话：它们只是占位，不应成为历史垃圾；
  // 删光时也正常写入空态，否则旧数据重启后复活）
  useEffect(() => {
    if (!loadedRef.current) return;
    const toSave = state.conversations.filter(
      (c) => c.messages.length > 0 || c.id === state.currentConversationId
    );
    chrome.storage.local.set(
      {
        [STORAGE_KEYS.CONVERSATIONS]: toSave,
        [STORAGE_KEYS.CURRENT_CONVERSATION]: state.currentConversationId,
      },
      () => {
        // 对话含 base64 图片可能超出 storage 配额：读取 lastError 吞掉告警，不影响内存态
        if (chrome.runtime.lastError) {
          console.warn('[AI Sidebar] 对话持久化失败：', chrome.runtime.lastError.message);
        }
      }
    );
  }, [state.conversations, state.currentConversationId]);

  // 连接 background（含自动重连）
  useEffect(() => {
    let cancelled = false;

    const handleMessage = (message: ExtensionMessage) => {
      const convId = currentConversationIdRef.current;

      switch (message.type) {
        case MessageType.ASK_WITH_SELECTION: {
          dispatch({ type: 'SET_PENDING_CONTEXT', context: message.payload as PageContext });
          break;
        }

        case MessageType.SUMMARIZE_PAGE: {
          runSummarizePageRef.current(message.payload as PageContext);
          break;
        }

        case MessageType.TRANSLATE_TEXT: {
          runTranslateSelectionRef.current(message.payload as PageContext);
          break;
        }

        case MessageType.RECEIVE_REPLY_CHUNK: {
          if (!convId) return;
          if (!currentAssistantMessageIdRef.current) {
            const assistantMsg: ChatMessage = {
              id: uuidv4(),
              role: 'assistant',
              content: message.payload.content,
              reasoning: message.payload.reasoning,
              timestamp: Date.now(),
              isStreaming: true,
            };
            currentAssistantMessageIdRef.current = assistantMsg.id;
            dispatch({ type: 'ADD_MESSAGE', conversationId: convId, message: assistantMsg });
            dispatch({ type: 'SET_GENERATION_STATUS', status: 'generating' });
          } else {
            dispatch({
              type: 'UPDATE_MESSAGE',
              conversationId: convId,
              messageId: currentAssistantMessageIdRef.current,
              content: message.payload.content,
              reasoning: message.payload.reasoning,
            });
          }
          break;
        }

        case MessageType.RECEIVE_REPLY_DONE: {
          if (currentAssistantMessageIdRef.current && convId) {
            dispatch({
              type: 'SET_STREAMING',
              conversationId: convId,
              messageId: currentAssistantMessageIdRef.current,
              isStreaming: false,
            });
            if (message.payload?.content !== undefined) {
              dispatch({
                type: 'UPDATE_MESSAGE',
                conversationId: convId,
                messageId: currentAssistantMessageIdRef.current,
                content: message.payload.content,
                reasoning: message.payload.reasoning,
              });
            }
          }
          currentAssistantMessageIdRef.current = null;
          dispatch({ type: 'SET_GENERATION_STATUS', status: 'idle' });
          break;
        }

        case MessageType.RECEIVE_REPLY_ERROR: {
          const errMsg = `⚠️ ${message.payload?.message || '发生错误'}`;
          if (currentAssistantMessageIdRef.current && convId) {
            // 已有流式占位，替换为错误
            dispatch({
              type: 'SET_STREAMING',
              conversationId: convId,
              messageId: currentAssistantMessageIdRef.current,
              isStreaming: false,
            });
            dispatch({
              type: 'UPDATE_MESSAGE',
              conversationId: convId,
              messageId: currentAssistantMessageIdRef.current,
              content: errMsg,
            });
          } else if (convId) {
            // 没有占位，新增一条错误消息
            dispatch({
              type: 'ADD_MESSAGE',
              conversationId: convId,
              message: {
                id: uuidv4(),
                role: 'assistant',
                content: errMsg,
                timestamp: Date.now(),
              },
            });
          }
          currentAssistantMessageIdRef.current = null;
          dispatch({ type: 'SET_GENERATION_STATUS', status: 'idle' });
          break;
        }

        case MessageType.STATUS_UPDATE: {
          dispatch({
            type: 'SET_CONNECTION_STATUS',
            status: message.payload?.status || 'unconfigured',
          });
          break;
        }

        case MessageType.SETTINGS_UPDATED: {
          dispatch({ type: 'SET_SETTINGS', settings: message.payload as Settings });
          break;
        }
      }
    };

    const connectPort = () => {
      const port = chrome.runtime.connect({ name: 'sidepanel' });
      portRef.current = port;

      port.onMessage.addListener(handleMessage);

      port.onDisconnect.addListener(() => {
        portRef.current = null;
        if (!cancelled) {
          // Service worker 被 Chrome 杀掉后自动重连（connect 会唤醒 SW）
          setTimeout(connectPort, 100);
        }
      });

      // 重新拉取设置 + 连接状态
      port.postMessage({ type: MessageType.GET_SETTINGS });
      port.postMessage({ type: MessageType.CHECK_STATUS });
    };

    reconnectRef.current = () => {
      if (!portRef.current && !cancelled) {
        connectPort();
      }
    };

    connectPort();

    return () => {
      cancelled = true;
      portRef.current?.disconnect();
    };
  }, []);

  /**
   * 发送主链路：用户消息入库（含 displayContent 分离）→ 更新标题 → 发给 background。
   * 普通输入与技能（总结当前页）共用；apiText 应已包含烘焙的网页上下文。
   * images 为 data URL 列表，随消息入库（气泡展示 + 历史重发）。
   */
  const internalSend = useCallback(
    (apiText: string, displayText?: string, images?: string[]) => {
      let convId = currentConversationIdRef.current;
      if (!convId) {
        // 面板刚打开、会话尚未加载完成（如右键总结首次触发）：立即补建
        convId = uuidv4();
        dispatch({
          type: 'CREATE_CONVERSATION',
          conversation: {
            id: convId,
            title: '新对话',
            messages: [],
            createdAt: Date.now(),
            updatedAt: Date.now(),
          },
        });
      }

      // 取发送前的历史（不含本轮 user，不含流式占位，不含错误提示消息）
      const conv = state.conversations.find((c) => c.id === convId);
      const usable = (conv?.messages || []).filter(
        (m) =>
          (m.role === 'user' || m.role === 'assistant') &&
          m.content &&
          !m.isStreaming &&
          !m.content.startsWith('⚠️')
      );
      // 滑动窗口：首轮问答（通常携带网页上下文）始终保留 + 最近 N 条
      const windowed =
        usable.length > HISTORY_RECENT_MESSAGES + 2
          ? [usable[0], usable[1], ...usable.slice(-HISTORY_RECENT_MESSAGES)]
          : usable;
      const history: HistoryEntry[] = windowed.map((m) => ({
        role: m.role as 'user' | 'assistant',
        content: m.content,
        ...(m.images && m.images.length ? { images: m.images } : {}),
      }));

      const imgs = images && images.length ? images : undefined;
      const shown = displayText ?? apiText;
      const userMsg: ChatMessage = {
        id: uuidv4(),
        role: 'user',
        content: apiText,
        ...(apiText !== shown ? { displayContent: shown } : {}),
        ...(imgs ? { images: imgs } : {}),
        timestamp: Date.now(),
      };
      dispatch({ type: 'ADD_MESSAGE', conversationId: convId, message: userMsg });

      // 首条消息更新对话标题（用展示文本而非拼接后的长文本；纯图片消息给默认标题）
      if (!conv || conv.messages.length === 0) {
        const base = shown || '[图片]';
        const title = base.slice(0, 20) + (base.length > 20 ? '...' : '');
        dispatch({ type: 'RENAME_CONVERSATION', conversationId: convId, title });
      }

      if (!portRef.current) {
        reconnectRef.current();
      }
      portRef.current?.postMessage({
        type: MessageType.SEND_MESSAGE,
        payload: { text: apiText, images: imgs, history },
      });
    },
    [state.conversations]
  );

  const sendMessage = useCallback(
    (text: string, images?: string[]) => {
      const displayText = text.trim();
      // 网页上下文随消息带过来的图片与用户粘贴/选择的图片合并
      const contextImages = state.pendingContext?.images;
      const merged = [...(contextImages || []), ...(images || [])];
      const mergedImages = merged.length ? merged.slice(0, MAX_IMAGES_PER_MESSAGE) : undefined;
      if (!displayText && !mergedImages) return;

      const context = state.pendingContext;
      // 网页上下文在此烘焙进 API 文本：随历史固化，后续轮次持续可见
      const apiText = context
        ? buildUserContent(displayText, context, state.settings.pageContextMode)
        : displayText;

      internalSend(apiText, displayText, mergedImages);

      // 清除待发送上下文
      if (context) {
        dispatch({ type: 'SET_PENDING_CONTEXT', context: null });
      }
    },
    [state.pendingContext, state.settings.pageContextMode, internalSend]
  );

  /** 技能发送前防御：技能为程序触发（UI 无法拦截），生成中先停止，避免两条流混入同一消息 */
  const stopIfGenerating = useCallback(() => {
    if (state.generationStatus === 'generating') {
      portRef.current?.postMessage({ type: MessageType.STOP_GENERATION });
    }
  }, [state.generationStatus]);

  /** 「总结当前页」技能：内置 prompt + 完整正文，气泡显示友好标题 */
  const runSummarizePage = useCallback(
    (context: PageContext) => {
      stopIfGenerating();
      const displayText = `总结当前页：《${context.title || '未命名页面'}》`;
      const apiText = buildUserContent(
        SUMMARIZE_PAGE_PROMPT,
        { ...context, attachFullPage: true },
        'full'
      );
      internalSend(apiText, displayText);
    },
    [stopIfGenerating, internalSend]
  );

  /** 「翻译选中内容」技能：内置 prompt + 片段前后文窗口（语境选词），气泡显示片段摘要 */
  const runTranslateSelection = useCallback(
    (context: PageContext) => {
      stopIfGenerating();
      const snippet =
        context.selection.length > 30 ? context.selection.slice(0, 30) + '…' : context.selection;
      const displayText = `翻译："${snippet}"`;
      const apiText = buildUserContent(TRANSLATE_SELECTION_PROMPT, context, 'window');
      internalSend(apiText, displayText);
    },
    [stopIfGenerating, internalSend]
  );

  useEffect(() => {
    runSummarizePageRef.current = runSummarizePage;
  }, [runSummarizePage]);

  useEffect(() => {
    runTranslateSelectionRef.current = runTranslateSelection;
  }, [runTranslateSelection]);

  /** 空状态「总结当前页」按钮：先取当前标签页上下文，再触发技能 */
  const summarizeCurrentPage = useCallback(async () => {
    if (!portRef.current) {
      reconnectRef.current();
    }
    const port = portRef.current;
    if (!port) return;
    const ctx = await new Promise<PageContext | null>((resolve) => {
      const listener = (msg: ExtensionMessage) => {
        if (msg.type === MessageType.TAB_CONTEXT_RESULT) {
          port.onMessage.removeListener(listener);
          resolve((msg.payload as PageContext | null) ?? null);
        }
      };
      port.onMessage.addListener(listener);
      port.postMessage({ type: MessageType.GET_TAB_CONTEXT });
    });
    if (ctx && (ctx.url || ctx.title)) {
      runSummarizePage(ctx);
    }
  }, [runSummarizePage]);

  const stopGeneration = useCallback(() => {
    if (!portRef.current) {
      reconnectRef.current();
    }
    portRef.current?.postMessage({ type: MessageType.STOP_GENERATION });
    dispatch({ type: 'SET_GENERATION_STATUS', status: 'stopping' });
  }, []);

  const createNewConversation = useCallback(() => {
    // 已有空对话时直接切换到它，避免重复创建 0 消息的占位对话
    const existingEmpty = stateRef.current.conversations.find((c) => c.messages.length === 0);
    if (existingEmpty) {
      dispatch({ type: 'SWITCH_CONVERSATION', conversationId: existingEmpty.id });
      return;
    }
    const newConv: Conversation = {
      id: uuidv4(),
      title: '新对话',
      messages: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    dispatch({ type: 'CREATE_CONVERSATION', conversation: newConv });
  }, []);

  const clearPendingContext = useCallback(() => {
    dispatch({ type: 'SET_PENDING_CONTEXT', context: null });
  }, []);

  /**
   * 对话回滚：删除目标消息及其后所有消息。
   * 若目标为用户消息，将其原文（含图片）恢复到输入框，便于修正后重发（重试场景）。
   */
  const rollbackToMessage = useCallback((messageId: string) => {
    const convId = currentConversationIdRef.current;
    if (!convId) return;
    const conv = stateRef.current.conversations.find((c) => c.id === convId);
    const target = conv?.messages.find((m) => m.id === messageId);
    if (!conv || !target) return;
    dispatch({ type: 'ROLLBACK_MESSAGES', conversationId: convId, messageId });
    if (target.role === 'user') {
      dispatch({
        type: 'SET_RESTORED_INPUT',
        text: target.displayContent ?? target.content,
        images: target.images ?? null,
      });
    }
  }, []);

  const clearRestoredInput = useCallback(() => {
    dispatch({ type: 'SET_RESTORED_INPUT', text: null, images: null });
  }, []);

  /** 移除待发送网页上下文中的单张图片（图片全移除且无文字片段时，上下文即失去意义，整体清除） */
  const removeContextImage = useCallback(
    (index: number) => {
      const ctx = stateRef.current.pendingContext;
      if (!ctx?.images) return;
      const images = ctx.images.filter((_, i) => i !== index);
      if (!images.length && !ctx.selection) {
        dispatch({ type: 'SET_PENDING_CONTEXT', context: null });
        return;
      }
      dispatch({
        type: 'SET_PENDING_CONTEXT',
        context: { ...ctx, images: images.length ? images : undefined },
      });
    },
    []
  );

  /** 「附加当前页」：取当前标签页上下文并挂到输入卡片（发送时带完整正文） */
  const attachCurrentPage = useCallback(() => {
    return new Promise<boolean>((resolve) => {
      if (!portRef.current) {
        reconnectRef.current();
      }
      const port = portRef.current;
      if (!port) {
        resolve(false);
        return;
      }
      const listener = (msg: ExtensionMessage) => {
        if (msg.type === MessageType.TAB_CONTEXT_RESULT) {
          port.onMessage.removeListener(listener);
          const ctx = msg.payload as PageContext | null;
          if (ctx && (ctx.url || ctx.title)) {
            dispatch({ type: 'SET_PENDING_CONTEXT', context: { ...ctx, attachFullPage: true } });
            resolve(true);
          } else {
            resolve(false);
          }
        }
      };
      port.onMessage.addListener(listener);
      port.postMessage({ type: MessageType.GET_TAB_CONTEXT });
    });
  }, []);

  /**
   * 保存设置并等待 background 回执（成功 SETTINGS_UPDATED / 失败 SETTINGS_SAVE_ERROR）。
   * 返回结果供调用方提示错误或回滚；不 await 的旧调用（fire-and-forget）不受影响。
   */
  const saveSettings = useCallback((settings: Settings) => {
    return new Promise<{ ok: boolean; error?: string }>((resolve) => {
      if (!portRef.current) {
        reconnectRef.current();
      }
      const port = portRef.current;
      if (!port) {
        resolve({ ok: false, error: '未连接到 background' });
        return;
      }
      let settled = false;
      let timer: number | undefined;
      const cleanup = () => {
        port.onMessage.removeListener(listener);
        if (timer) window.clearTimeout(timer);
      };
      const finish = (ok: boolean, error?: string) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve({ ok, error });
      };
      const listener = (msg: ExtensionMessage) => {
        if (msg.type === MessageType.SETTINGS_UPDATED) {
          finish(true);
        } else if (msg.type === MessageType.SETTINGS_SAVE_ERROR) {
          finish(false, msg.payload?.message || '保存失败');
        }
      };
      port.onMessage.addListener(listener);
      // 兜底超时：background 无回执（如 service worker 异常）时避免前端永久等待
      timer = window.setTimeout(() => finish(false, '保存超时，请重试'), 10000);
      port.postMessage({ type: MessageType.SAVE_SETTINGS, payload: settings });
    });
  }, []);

  const fetchModels = useCallback((baseUrl: string, apiKey: string) => {
    return new Promise<{ models?: string[]; error?: string }>((resolve) => {
      if (!portRef.current) {
        reconnectRef.current();
      }
      const port = portRef.current;
      if (!port) {
        resolve({ error: '未连接到 background' });
        return;
      }
      const listener = (msg: ExtensionMessage) => {
        if (msg.type === MessageType.MODELS_RESULT) {
          port.onMessage.removeListener(listener);
          resolve(msg.payload as { models?: string[]; error?: string });
        }
      };
      port.onMessage.addListener(listener);
      port.postMessage({ type: MessageType.FETCH_MODELS, payload: { baseUrl, apiKey } });
    });
  }, []);

  const testConnection = useCallback((baseUrl: string, apiKey: string) => {
    return new Promise<{ ok: boolean; error?: string; modelCount?: number }>((resolve) => {
      if (!portRef.current) {
        reconnectRef.current();
      }
      const port = portRef.current;
      if (!port) {
        resolve({ ok: false, error: '未连接到 background' });
        return;
      }
      const listener = (msg: ExtensionMessage) => {
        if (msg.type === MessageType.TEST_RESULT) {
          port.onMessage.removeListener(listener);
          resolve(msg.payload as { ok: boolean; error?: string; modelCount?: number });
        }
      };
      port.onMessage.addListener(listener);
      port.postMessage({ type: MessageType.TEST_CONNECTION, payload: { baseUrl, apiKey } });
    });
  }, []);

  const isConfigured = !!(
    state.settings.baseUrl &&
    state.settings.apiKey &&
    state.settings.model
  );

  return (
    <ChatContext.Provider
      value={{
        state,
        dispatch,
        sendMessage,
        stopGeneration,
        createNewConversation,
        clearPendingContext,
        removeContextImage,
        rollbackToMessage,
        clearRestoredInput,
        attachCurrentPage,
        summarizeCurrentPage,
        saveSettings,
        fetchModels,
        testConnection,
        currentConversation,
        isConfigured,
      }}
    >
      {children}
    </ChatContext.Provider>
  );
}

export function useChat() {
  const context = useContext(ChatContext);
  if (!context) {
    throw new Error('useChat must be used within ChatProvider');
  }
  return context;
}

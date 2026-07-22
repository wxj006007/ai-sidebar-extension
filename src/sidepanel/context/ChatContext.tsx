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
import { STORAGE_KEYS, DEFAULT_SETTINGS } from '../../shared/constants';
import { buildUserContent } from '../../shared/context-format';

interface ChatState {
  conversations: Conversation[];
  currentConversationId: string | null;
  connectionStatus: ConnectionStatus;
  generationStatus: GenerationStatus;
  settings: Settings;
  pendingContext: PageContext | null;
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
  | { type: 'LOAD_STATE'; state: Partial<ChatState> };

const initialState: ChatState = {
  conversations: [],
  currentConversationId: null,
  connectionStatus: 'unconfigured',
  generationStatus: 'idle',
  settings: DEFAULT_SETTINGS,
  pendingContext: null,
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

    case 'LOAD_STATE':
      return { ...state, ...action.state };

    default:
      return state;
  }
}

interface ChatContextValue {
  state: ChatState;
  dispatch: React.Dispatch<ChatAction>;
  sendMessage: (text: string) => void;
  stopGeneration: () => void;
  createNewConversation: () => void;
  clearPendingContext: () => void;
  attachCurrentPage: () => Promise<boolean>;
  saveSettings: (settings: Settings) => void;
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

  // 加载历史对话
  useEffect(() => {
    chrome.storage.local.get(
      [STORAGE_KEYS.CONVERSATIONS, STORAGE_KEYS.CURRENT_CONVERSATION],
      (result: { [key: string]: any }) => {
        const conversations: Conversation[] = result[STORAGE_KEYS.CONVERSATIONS] || [];
        const currentId: string | null = result[STORAGE_KEYS.CURRENT_CONVERSATION] || null;
        if (conversations.length > 0) {
          dispatch({
            type: 'LOAD_STATE',
            state: { conversations, currentConversationId: currentId || conversations[0].id },
          });
        } else {
          createNewConversation();
        }
      }
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 持久化对话
  useEffect(() => {
    if (state.conversations.length > 0) {
      chrome.storage.local.set({
        [STORAGE_KEYS.CONVERSATIONS]: state.conversations,
        [STORAGE_KEYS.CURRENT_CONVERSATION]: state.currentConversationId,
      });
    }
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

  const sendMessage = useCallback(
    (text: string) => {
      const convId = state.currentConversationId;
      const displayText = text.trim();
      if (!convId || !displayText) return;

      // 取发送前的历史（不含本轮 user，不含流式占位）
      const history: HistoryEntry[] = (currentConversation?.messages || [])
        .filter((m) => (m.role === 'user' || m.role === 'assistant') && m.content && !m.isStreaming)
        .map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content }));

      const context = state.pendingContext;
      // 网页上下文在此烘焙进 API 文本：随历史固化，后续轮次持续可见
      const apiText = context
        ? buildUserContent(displayText, context, state.settings.pageContextMode)
        : displayText;

      const userMsg: ChatMessage = {
        id: uuidv4(),
        role: 'user',
        content: apiText,
        ...(apiText !== displayText ? { displayContent: displayText } : {}),
        timestamp: Date.now(),
      };
      dispatch({ type: 'ADD_MESSAGE', conversationId: convId, message: userMsg });

      // 首条消息更新对话标题（用用户原文而非拼接后的长文本）
      if (currentConversation && currentConversation.messages.length === 0) {
        const title = displayText.slice(0, 20) + (displayText.length > 20 ? '...' : '');
        dispatch({ type: 'RENAME_CONVERSATION', conversationId: convId, title });
      }

      if (!portRef.current) {
        reconnectRef.current();
      }
      portRef.current?.postMessage({
        type: MessageType.SEND_MESSAGE,
        payload: { text: apiText, history },
      });

      // 清除待发送上下文
      if (context) {
        dispatch({ type: 'SET_PENDING_CONTEXT', context: null });
      }
    },
    [state.currentConversationId, state.pendingContext, state.settings.pageContextMode, currentConversation]
  );

  const stopGeneration = useCallback(() => {
    if (!portRef.current) {
      reconnectRef.current();
    }
    portRef.current?.postMessage({ type: MessageType.STOP_GENERATION });
    dispatch({ type: 'SET_GENERATION_STATUS', status: 'stopping' });
  }, []);

  const createNewConversation = useCallback(() => {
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

  const saveSettings = useCallback((settings: Settings) => {
    if (!portRef.current) {
      reconnectRef.current();
    }
    portRef.current?.postMessage({ type: MessageType.SAVE_SETTINGS, payload: settings });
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
        attachCurrentPage,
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

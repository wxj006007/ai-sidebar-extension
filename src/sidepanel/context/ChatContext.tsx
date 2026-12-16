import { createContext, useContext, useEffect, useReducer, useRef, useState, type ReactNode } from 'react';
import { MAX_IMAGES_PER_MESSAGE } from '../../shared/constants';
import { isReady } from '../../shared/settings';
import { MessageType, type ChatMessage, type ExtensionMessage, type PageContext, type SettingsPatch, type ModelCatalog } from '../../shared/types';
import type { HistorySnapshot, PanelPlatform } from '../platform';
import { chatReducer, initialState, newConversation } from './chat-state';
import { canSend, compose, emptyDraft, historyFor, pageImages, splitPrompt, type Draft } from './compose';
import { usePanelPort } from './usePanelPort';

const unavailable = '后台未响应，请稍后重试';
const unreadable = '无法读取此页正文，请切换到普通网页或刷新页面后重试';

function useChatController(platform: PanelPlatform, history: HistorySnapshot) {
  const [state, dispatch] = useReducer(chatReducer, history, initialState);
  const { currentConversationId: id, conversations, settings, reply } = state;
  const currentConversation = conversations.find(c => c.id === id)!;
  const draft = state.drafts[id] ?? emptyDraft;
  const isConfigured = isReady(settings);
  const [pageAction, setPageAction] = useState<ExtensionMessage>();
  const [reading, setReading] = useState(false);
  const [historyError, setHistoryError] = useState(false);
  const saved = useRef<HistorySnapshot>({ conversations, currentConversationId: id });
  const saving = useRef(Promise.resolve());

  // 仅提交稳定的对话记录，流式分片保存在 reply 中，完成时才并入历史。
  useEffect(() => {
    const next = { conversations, currentConversationId: id };
    if (saved.current.conversations === conversations && saved.current.currentConversationId === id) return;
    saving.current = saving.current.then(async () => {
      try {
        await platform.save(saved.current, next);
        saved.current = next;
        setHistoryError(false);
      } catch {
        setHistoryError(true);
      }
    });
  }, [platform, conversations, id]);

  useEffect(() => {
    if (!state.notice) return;
    const timer = window.setTimeout(() => dispatch({ type: 'NOTICE', text: '' }), 4500);
    return () => window.clearTimeout(timer);
  }, [state.notice]);

  function notify(text: string) { dispatch({ type: 'NOTICE', text }); }
  function updateDraft(patch: Partial<Draft>) { dispatch({ type: 'DRAFT', conversationId: id, patch }); }

  function receive(message: ExtensionMessage) {
    const { type, payload, requestId } = message;
    switch (type) {
      case MessageType.SETTINGS_UPDATED:
        dispatch({ type: 'SET_SETTINGS', settings: payload });
        break;
      case MessageType.STATUS_UPDATE:
        if (payload?.status === 'error') notify(payload.message);
        break;
      case MessageType.ASK_WITH_SELECTION:
        dispatch({ type: 'ATTACH_PAGE', conversationId: id, page: payload });
        break;
      case MessageType.SUMMARIZE_PAGE:
      case MessageType.TRANSLATE_TEXT:
        setPageAction(message);
        break;
      case MessageType.RECEIVE_REPLY_CHUNK:
      case MessageType.RECEIVE_REPLY_DONE:
      case MessageType.RECEIVE_REPLY_ERROR:
        if (!requestId) break;
        dispatch({
          type: 'REPLY', requestId, done: type !== MessageType.RECEIVE_REPLY_CHUNK,
          patch: type === MessageType.RECEIVE_REPLY_ERROR
            ? { error: payload.message } : { content: payload.content, reasoning: payload.reasoning },
        });
        break;
    }
  }
  const port = usePanelPort(platform, receive, () => dispatch({ type: 'DISCONNECT' }));

  function start(user: ChatMessage, previous: ChatMessage[], clearDraft: boolean) {
    const model = settings.savedModels.find(m => m.uid === settings.model);
    const requestId = crypto.randomUUID();
    dispatch({
      type: 'SEND', conversationId: id, messages: [...previous, user], clearDraft,
      reply: {
        id: requestId, timestamp: Date.now(), role: 'assistant', content: '', isStreaming: true,
        modelLabel: model?.alias || model?.id,
      },
    });
    const sent = port.send({
      type: MessageType.SEND_MESSAGE, requestId,
      payload: { text: user.content, images: user.images, history: historyFor(previous) },
    });
    if (!sent) dispatch({ type: 'DISCONNECT' });
  }

  function sendMessage() {
    if (reply || !isConfigured || !canSend(draft)) return;
    if (draft.images.length + pageImages(draft).length > MAX_IMAGES_PER_MESSAGE) {
      notify('最多附加 ' + MAX_IMAGES_PER_MESSAGE + ' 张图片，请移除多余图片');
      return;
    }
    start(compose(draft, settings.pageContextMode), currentConversation.messages, true);
  }

  function resend(messageId: string, editedQuestion?: string) {
    if (reply || !isConfigured) return;
    const messages = currentConversation.messages;
    const index = messages.findIndex(m => m.id === messageId);
    const user = messages[index];
    if (user?.role !== 'user') return;
    const next = { ...user, id: crypto.randomUUID(), timestamp: Date.now() };
    if (editedQuestion !== undefined) {
      next.content = splitPrompt(user).prefix + editedQuestion;
      next.displayContent = editedQuestion;
    }
    start(next, messages.slice(0, index), false);
  }

  function stopGeneration() {
    if (!reply || state.stopping) return;
    dispatch({ type: 'STOP' });
    if (!port.send({ type: MessageType.STOP_GENERATION, requestId: reply.id })) dispatch({ type: 'DISCONNECT' });
  }

  // 网页入口和欢迎页共用同一条技能路径。配置未完成或正在生成时只挂到草稿，避免打断回复。
  function handlePageAction({ type, payload: context }: ExtensionMessage) {
    const summary = type === MessageType.SUMMARIZE_PAGE;
    if (summary && !context?.text) return notify(unreadable);
    const action: Draft = {
      ...emptyDraft, tool: summary ? 'summary' : 'translate',
      contexts: [summary ? { ...context, attachFullPage: true } : context],
    };
    if (reply || !isConfigured) {
      dispatch({ type: 'ATTACH_PAGE', conversationId: id, page: action.contexts[0] });
      updateDraft({ tool: action.tool, option: undefined });
      notify(reply ? '已放入输入框，当前回复结束后可发送' : '请先连接模型，内容已暂存');
      return;
    }
    start(compose(action, settings.pageContextMode), currentConversation.messages, false);
  }
  useEffect(() => {
    if (!pageAction || !state.settingsLoaded) return;
    handlePageAction(pageAction);
    setPageAction(undefined);
  }, [pageAction, state.settingsLoaded]);

  async function readPage(summary = false) {
    if (reading) return;
    setReading(true);
    const result = await port.request(MessageType.GET_TAB_CONTEXT);
    setReading(false);
    const context: PageContext | undefined = result?.payload;
    if (!context?.text) return notify(result ? unreadable : unavailable);
    if (summary) handlePageAction({ type: MessageType.SUMMARIZE_PAGE, payload: context });
    else dispatch({ type: 'ATTACH_PAGE', conversationId: id, page: { ...context, attachFullPage: true } });
  }

  function createNewConversation() {
    const existing = conversations.find(c => !c.messages.length);
    if (existing) dispatch({ type: 'SWITCH_CONVERSATION', conversationId: existing.id });
    else dispatch({ type: 'CREATE_CONVERSATION', conversation: newConversation() });
  }

  async function saveSettings(patch: SettingsPatch) {
    const result = await port.request(MessageType.SAVE_SETTINGS, patch);
    if (result?.type === MessageType.SETTINGS_UPDATED) return { ok: true, error: undefined };
    return { ok: false, error: (result?.payload?.message || unavailable) as string };
  }

  async function fetchModels(baseUrl: string, apiKey: string): Promise<Partial<ModelCatalog> & { error?: string }> {
    const result = await port.request(MessageType.FETCH_MODELS, { baseUrl, apiKey });
    return result?.payload ?? { error: unavailable };
  }

  async function testConnection(baseUrl: string, apiKey: string): Promise<{ ok: boolean; error?: string; modelCount?: number }> {
    const result = await port.request(MessageType.TEST_CONNECTION, { baseUrl, apiKey });
    return result?.payload ?? { ok: false, error: unavailable };
  }

  return {
    state, dispatch, currentConversation, isConfigured, draft, updateDraft, notify, historyError,
    sendMessage, stopGeneration, resend, readPage, reading, createNewConversation,
    saveSettings, fetchModels, testConnection,
  };
}

const ChatContext = createContext<ReturnType<typeof useChatController> | null>(null);

export function ChatProvider({ platform, history, children }: {
  platform: PanelPlatform; history: HistorySnapshot; children: ReactNode;
}) {
  const value = useChatController(platform, history);
  return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>;
}

export function useChat() {
  const context = useContext(ChatContext);
  if (!context) throw new Error('useChat must be used within ChatProvider');
  return context;
}

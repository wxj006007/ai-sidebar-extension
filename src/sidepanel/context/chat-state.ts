import { DEFAULT_CONVERSATION_TITLE, DEFAULT_SETTINGS } from '../../shared/constants.ts';
import type { ChatMessage, Conversation, PageContext, Settings } from '../../shared/types.ts';
import type { HistorySnapshot } from '../platform.ts';
import { emptyDraft, type Draft } from './compose.ts';

export function newConversation(): Conversation {
  const now = Date.now();
  return { id: crypto.randomUUID(), title: DEFAULT_CONVERSATION_TITLE, messages: [], createdAt: now, updatedAt: now };
}

export interface ChatState {
  conversations: Conversation[];
  currentConversationId: string;
  settings: Settings;
  settingsLoaded: boolean;
  drafts: Record<string, Draft>;
  generatingConversationId: string | null;
  reply: ChatMessage | null;
  stopping: boolean;
  notice: string;
}

export function initialState(history: HistorySnapshot): ChatState {
  // 旧版本每个分片都会写入历史。重新打开时，残留的分片只作普通消息展示。
  const conversations = history.conversations.map(c => ({
    ...c, messages: c.messages.map(m => m.isStreaming ? { ...m, isStreaming: false } : m),
  }));
  if (!conversations.length) conversations.push(newConversation());
  const current = conversations.find(c => c.id === history.currentConversationId) ?? conversations[0];
  return {
    conversations, currentConversationId: current.id, settings: DEFAULT_SETTINGS, settingsLoaded: false,
    drafts: {}, generatingConversationId: null, reply: null, stopping: false, notice: '',
  };
}

type Action =
  | { type: 'CREATE_CONVERSATION'; conversation: Conversation }
  | { type: 'SWITCH_CONVERSATION' | 'DELETE_CONVERSATION' | 'TOGGLE_PIN'; conversationId: string }
  | { type: 'RENAME_CONVERSATION'; conversationId: string; title: string }
  | { type: 'SET_SETTINGS'; settings: Settings }
  | { type: 'ATTACH_PAGE'; conversationId: string; page: PageContext }
  | { type: 'DRAFT'; conversationId: string; patch: Partial<Draft> }
  | { type: 'SEND'; conversationId: string; messages: ChatMessage[]; reply: ChatMessage; clearDraft: boolean }
  | { type: 'REPLY'; requestId: string; patch: Partial<ChatMessage>; done: boolean }
  | { type: 'STOP' }
  | { type: 'DISCONNECT' }
  | { type: 'NOTICE'; text: string };

function update(state: ChatState, id: string, change: (c: Conversation) => Conversation) {
  return state.conversations.map(c => c.id === id ? change(c) : c);
}

export function chatReducer(state: ChatState, action: Action): ChatState {
  switch (action.type) {
    case 'CREATE_CONVERSATION':
      return { ...state, conversations: [action.conversation, ...state.conversations], currentConversationId: action.conversation.id };
    case 'SWITCH_CONVERSATION':
      return { ...state, currentConversationId: action.conversationId };
    case 'DELETE_CONVERSATION': {
      if (action.conversationId === state.generatingConversationId) return state;
      const conversations = state.conversations.filter(c => c.id !== action.conversationId);
      if (!conversations.length) conversations.push(newConversation());
      const currentConversationId = state.currentConversationId === action.conversationId
        ? conversations[0].id : state.currentConversationId;
      const drafts = { ...state.drafts };
      delete drafts[action.conversationId];
      return { ...state, conversations, currentConversationId, drafts };
    }
    case 'RENAME_CONVERSATION':
      return { ...state, conversations: update(state, action.conversationId, c => ({ ...c, title: action.title })) };
    case 'TOGGLE_PIN':
      return { ...state, conversations: update(state, action.conversationId, c => ({ ...c, pinned: !c.pinned })) };
    case 'SET_SETTINGS':
      return { ...state, settings: action.settings, settingsLoaded: true };
    case 'ATTACH_PAGE': {
      const { conversationId, page } = action;
      const previous = state.drafts[conversationId] ?? emptyDraft;
      const contexts = [...previous.contexts.filter(item => !item.attachFullPage), page];
      const fullPage = previous.contexts.find(item => item.attachFullPage);
      if (fullPage && !page.attachFullPage) contexts.push(fullPage);
      return chatReducer(state, { type: 'DRAFT', conversationId, patch: { contexts } });
    }
    case 'DRAFT': {
      const previous = state.drafts[action.conversationId] ?? emptyDraft;
      const draft = { ...previous, ...action.patch };
      return { ...state, drafts: { ...state.drafts, [action.conversationId]: draft } };
    }
    case 'SEND': {
      const { conversationId, messages, reply } = action;
      const first = messages[0];
      const text = (first.displayContent ?? first.content).replace(/\s+/g, ' ') || '图片对话';
      const title = text.length > 32 ? text.slice(0, 32) + '…' : text;
      return {
        ...state, reply, generatingConversationId: conversationId, stopping: false, notice: '',
        drafts: action.clearDraft ? { ...state.drafts, [conversationId]: emptyDraft } : state.drafts,
        conversations: update(state, conversationId, c => ({
          ...c, messages, title: c.messages.length ? c.title : title, updatedAt: reply.timestamp,
        })),
      };
    }
    case 'STOP':
      return { ...state, stopping: true };
    case 'DISCONNECT':
      if (!state.reply) return state;
      return chatReducer(state, {
        type: 'REPLY', requestId: state.reply.id, done: true, patch: { error: '连接中断，请重试' },
      });
    case 'REPLY': {
      const id = state.generatingConversationId;
      if (!state.reply || action.requestId !== state.reply.id || !id) return state;
      const reply = { ...state.reply, ...action.patch, isStreaming: !action.done };
      if (!action.done) return { ...state, reply };
      if (state.stopping && !reply.error) reply.stopped = true;
      return {
        ...state, reply: null, generatingConversationId: null, stopping: false,
        conversations: update(state, id, c => ({ ...c, messages: [...c.messages, reply] })),
      };
    }
    case 'NOTICE':
      return { ...state, notice: action.text };
  }
}

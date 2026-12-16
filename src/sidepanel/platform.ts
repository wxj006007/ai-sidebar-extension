import type { Conversation, ExtensionMessage } from '../shared/types';
import { STORAGE_KEYS } from '../shared/constants';

export interface PanelPort {
  send: (message: ExtensionMessage) => void;
  close: () => void;
}

export interface HistorySnapshot {
  conversations: Conversation[];
  currentConversationId: string | null;
}

export interface PanelPlatform {
  connect: (receive: (message: ExtensionMessage) => void, disconnect: () => void) => PanelPort;
  load: () => Promise<HistorySnapshot>;
  save: (previous: HistorySnapshot, next: HistorySnapshot) => Promise<void>;
}

const { CONVERSATIONS, CURRENT_CONVERSATION } = STORAGE_KEYS;

export const optionsPage = document.body.classList.contains('options-page');

export const extensionPlatform: PanelPlatform = {
  connect(receive, disconnect) {
    const port = chrome.runtime.connect({ name: optionsPage ? 'options' : 'sidepanel' });
    port.onMessage.addListener(receive);
    port.onDisconnect.addListener(disconnect);
    return {
      send: message => port.postMessage(message),
      close: () => port.disconnect(),
    };
  },
  async load() {
    const values = await chrome.storage.local.get([CONVERSATIONS, CURRENT_CONVERSATION]);
    return {
      conversations: (values[CONVERSATIONS] as Conversation[]) ?? [],
      currentConversationId: (values[CURRENT_CONVERSATION] as string) ?? null,
    };
  },
  async save(previous, next) {
    // 多个浏览器窗口共享历史。仅合并本面板改动过的会话，避免整份旧快照覆盖另一窗口。
    await navigator.locks.request(CONVERSATIONS, async () => {
      const before = new Map(previous.conversations.map(c => [c.id, c]));
      const { conversations } = await extensionPlatform.load();
      const merged = new Map(conversations.map(c => [c.id, c]));
      for (const conversation of next.conversations) {
        if (before.get(conversation.id) !== conversation) merged.set(conversation.id, conversation);
        before.delete(conversation.id);
      }
      for (const deletedId of before.keys()) merged.delete(deletedId);
      const history = [...merged.values()].filter(c => c.messages.length || c.id === next.currentConversationId);
      await chrome.storage.local.set({
        [CONVERSATIONS]: history,
        [CURRENT_CONVERSATION]: next.currentConversationId,
      });
    });
  },
};

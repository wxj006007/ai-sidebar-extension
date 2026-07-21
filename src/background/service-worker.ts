import { MessageType, ExtensionMessage, Settings, PageContext, HistoryEntry } from '../shared/types';
import { STORAGE_KEYS, DEFAULT_SETTINGS, CONTEXT_MENU_ID, SYSTEM_PROMPT } from '../shared/constants';

let sidePanelPort: chrome.runtime.Port | null = null;
/** 右键触发后缓存的上下文，待 sidepanel 连接时下发 */
let pendingContext: PageContext | null = null;
/** 当前流式请求的 AbortController，用于 stop */
let currentAbort: AbortController | null = null;

// ---------------------------------------------------------------------------
// 右键菜单
// ---------------------------------------------------------------------------
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: CONTEXT_MENU_ID,
    title: '问 AI',
    contexts: ['selection'],
  });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== CONTEXT_MENU_ID || !tab?.windowId) return;

  const context: PageContext = {
    selection: info.selectionText || '',
    title: tab.title || '',
    url: tab.url || '',
  };

  // 尝试向 content script 取正文摘要（取不到就留空，由 includePageText 开关决定是否使用）
  if (tab.id != null) {
    try {
      const resp: any = await chrome.tabs.sendMessage(tab.id, {
        type: MessageType.GET_PAGE_CONTEXT,
      });
      if (resp?.ok && resp?.context?.text) {
        context.text = resp.context.text;
      }
    } catch {
      // content script 未注入（如 chrome:// 页面），忽略
    }
  }

  pendingContext = context;
  await chrome.sidePanel.open({ windowId: tab.windowId });
});

// ---------------------------------------------------------------------------
// Side Panel 连接
// ---------------------------------------------------------------------------
chrome.action.onClicked.addListener(async (tab) => {
  await chrome.sidePanel.open({ windowId: tab.windowId });
});

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'sidepanel') return;
  sidePanelPort = port;

  port.onMessage.addListener((message: ExtensionMessage) =>
    handleSidePanelMessage(message, port)
  );
  port.onDisconnect.addListener(() => {
    sidePanelPort = null;
  });

  // 若有缓存的右键上下文，连接建立后下发
  if (pendingContext) {
    postToSidePanel({ type: MessageType.ASK_WITH_SELECTION, payload: pendingContext });
    pendingContext = null;
  }
});

async function handleSidePanelMessage(message: ExtensionMessage, port: chrome.runtime.Port) {
  switch (message.type) {
    case MessageType.SEND_MESSAGE:
      await handleSendMessage(message.payload);
      break;

    case MessageType.STOP_GENERATION:
      currentAbort?.abort();
      break;

    case MessageType.CHECK_STATUS:
      postToSidePanel({ type: MessageType.STATUS_UPDATE, payload: { status: 'connected' } });
      break;

    case MessageType.GET_SETTINGS: {
      const settings = await getSettings();
      port.postMessage({ type: MessageType.SETTINGS_UPDATED, payload: settings });
      break;
    }

    case MessageType.SAVE_SETTINGS: {
      const settings: Settings = { ...DEFAULT_SETTINGS, ...(message.payload || {}) };
      await saveSettings(settings);
      port.postMessage({ type: MessageType.SETTINGS_UPDATED, payload: settings });
      break;
    }

    case MessageType.FETCH_MODELS: {
      const { baseUrl, apiKey } = message.payload || {};
      const result = await fetchModels(baseUrl, apiKey);
      port.postMessage({ type: MessageType.MODELS_RESULT, payload: result });
      break;
    }
  }
}

// ---------------------------------------------------------------------------
// 设置读写
// ---------------------------------------------------------------------------
async function getSettings(): Promise<Settings> {
  return new Promise((resolve) => {
    chrome.storage.local.get([STORAGE_KEYS.SETTINGS], (result) => {
      resolve({ ...DEFAULT_SETTINGS, ...(result[STORAGE_KEYS.SETTINGS] || {}) });
    });
  });
}

async function saveSettings(settings: Settings): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEYS.SETTINGS]: settings });
}

async function fetchModels(
  baseUrl: string,
  apiKey: string
): Promise<{ models?: string[]; error?: string }> {
  if (!baseUrl) return { error: '请先填写 base_url' };
  try {
    const url = `${baseUrl.replace(/\/+$/, '')}/models`;
    const resp = await fetch(url, {
      headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
    });
    if (!resp.ok) return { error: `HTTP ${resp.status}` };
    const data = await resp.json();
    const models: string[] = (data?.data || [])
      .map((m: any) => m?.id)
      .filter(Boolean);
    return { models };
  } catch (e: any) {
    return { error: e?.message || '请求失败' };
  }
}

// ---------------------------------------------------------------------------
// 发送消息 + SSE 流式
// ---------------------------------------------------------------------------
async function handleSendMessage(payload: {
  text: string;
  context?: PageContext;
  history?: HistoryEntry[];
}) {
  const settings = await getSettings();
  if (!settings.baseUrl || !settings.apiKey || !settings.model) {
    postToSidePanel({
      type: MessageType.RECEIVE_REPLY_ERROR,
      payload: { message: '请先在设置中配置 base_url / api_key / model' },
    });
    return;
  }

  const messages = buildMessages(payload.text, payload.context, payload.history, settings);
  const url = `${settings.baseUrl.replace(/\/+$/, '')}/chat/completions`;

  currentAbort = new AbortController();
  let full = '';

  try {
    const resp = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${settings.apiKey}`,
      },
      body: JSON.stringify({
        model: settings.model,
        messages,
        stream: true,
      }),
      signal: currentAbort.signal,
    });

    if (!resp.ok || !resp.body) {
      const errText = await resp.text().catch(() => '');
      postToSidePanel({
        type: MessageType.RECEIVE_REPLY_ERROR,
        payload: { message: `API 错误 ${resp.status}: ${errText.slice(0, 300)}` },
      });
      return;
    }

    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || !trimmed.startsWith('data:')) continue;
        const data = trimmed.slice(5).trim();
        if (data === '[DONE]') {
          postToSidePanel({ type: MessageType.RECEIVE_REPLY_DONE, payload: { content: full } });
          return;
        }
        try {
          const json = JSON.parse(data);
          const delta: string = json?.choices?.[0]?.delta?.content || '';
          if (delta) {
            full += delta;
            postToSidePanel({
              type: MessageType.RECEIVE_REPLY_CHUNK,
              payload: { content: full, done: false },
            });
          }
        } catch {
          // 忽略无法解析的行（心跳、注释等）
        }
      }
    }
    // 流自然结束（未收到 [DONE]）
    postToSidePanel({ type: MessageType.RECEIVE_REPLY_DONE, payload: { content: full } });
  } catch (e: any) {
    if (e?.name === 'AbortError') {
      // 用户主动停止：以已累积内容作为最终结果
      postToSidePanel({ type: MessageType.RECEIVE_REPLY_DONE, payload: { content: full } });
    } else {
      postToSidePanel({
        type: MessageType.RECEIVE_REPLY_ERROR,
        payload: { message: e?.message || '请求失败' },
      });
    }
  } finally {
    currentAbort = null;
  }
}

function buildMessages(
  text: string,
  context: PageContext | undefined,
  history: HistoryEntry[] | undefined,
  settings: Settings
): { role: string; content: string }[] {
  const messages: { role: string; content: string }[] = [
    { role: 'system', content: SYSTEM_PROMPT },
  ];

  if (history && history.length) {
    for (const m of history) {
      messages.push({ role: m.role, content: m.content });
    }
  }

  let userContent: string;
  if (context && (context.selection || context.title || context.url)) {
    const parts: string[] = ['【网页上下文】'];
    if (context.title) parts.push(`标题: ${context.title}`);
    if (context.url) parts.push(`URL: ${context.url}`);
    if (context.selection) parts.push(`选中内容: ${context.selection}`);
    if (settings.includePageText && context.text) {
      parts.push(`页面正文摘要:\n${context.text}`);
    }
    parts.push('', `【问题】\n${text}`);
    userContent = parts.join('\n');
  } else {
    userContent = text;
  }
  messages.push({ role: 'user', content: userContent });
  return messages;
}

// ---------------------------------------------------------------------------
// 工具
// ---------------------------------------------------------------------------
function postToSidePanel(message: ExtensionMessage) {
  if (!sidePanelPort) return;
  try {
    sidePanelPort.postMessage(message);
  } catch {
    sidePanelPort = null;
  }
}

import { MessageType, ExtensionMessage, Settings, PageContext, HistoryEntry, SavedModel } from '../shared/types';
import {
  STORAGE_KEYS,
  DEFAULT_SETTINGS,
  CONTEXT_MENU_ID,
  CONTEXT_MENU_SUMMARIZE_ID,
  SYSTEM_PROMPT,
  MAX_IMAGES_PER_MESSAGE,
} from '../shared/constants';
import { blobToCompressedDataUrl } from '../shared/image-utils';
import { v4 as uuidv4 } from 'uuid';

let sidePanelPort: chrome.runtime.Port | null = null;
/** 右键触发后缓存的上下文，待 sidepanel 连接时下发 */
let pendingContext: PageContext | null = null;
/** 右键「总结当前页」缓存的上下文，待 sidepanel 连接时以 SUMMARIZE_PAGE 下发 */
let pendingSummary: PageContext | null = null;
/** 浮窗「翻译」缓存的上下文，待 sidepanel 连接时以 TRANSLATE_TEXT 下发 */
let pendingTranslate: PageContext | null = null;
/** 当前流式请求的 AbortController，用于 stop */
let currentAbort: AbortController | null = null;

// ---------------------------------------------------------------------------
// 右键菜单
// ---------------------------------------------------------------------------
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: CONTEXT_MENU_ID,
    title: '问 AI',
    contexts: ['selection', 'image'],
  });
  chrome.contextMenus.create({
    id: CONTEXT_MENU_SUMMARIZE_ID,
    title: '总结当前页',
    contexts: ['page'],
  });
});

// ---------------------------------------------------------------------------
// 来自 Content Script（FAB）的一次性消息：打开侧边栏
// Chrome 116+ 起，content script 在用户手势内 sendMessage 到 background
// 调 sidePanel.open() 是被支持的（手势经消息往返保留）。
// ---------------------------------------------------------------------------
chrome.runtime.onMessage.addListener((message, sender) => {
  if (message?.type === MessageType.OPEN_SIDEPANEL && sender.tab?.windowId != null) {
    chrome.sidePanel.open({ windowId: sender.tab.windowId }).catch(() => {
      // 手势未保留时静默失败；用户仍可点工具栏图标打开
    });
  }
  // 选中浮窗「问 AI」：与右键菜单同一入口
  if (message?.type === MessageType.ASK_SELECTION && sender.tab) {
    const selection = typeof message?.payload?.selection === 'string' ? message.payload.selection : '';
    if (selection) void dispatchAskWithSelection(sender.tab, selection);
  }
  // 选中浮窗「翻译」：打开侧边栏自动发送翻译请求
  if (message?.type === MessageType.TRANSLATE_SELECTION && sender.tab) {
    const selection = typeof message?.payload?.selection === 'string' ? message.payload.selection : '';
    if (selection) void dispatchTranslateSelection(sender.tab, selection);
  }
  // FAB 小叉叉：把站点 hostname 并入隐藏列表并广播最新设置
  if (message?.type === MessageType.HIDE_FAB_ON_SITE) {
    const hostname = message?.payload?.hostname;
    if (typeof hostname === 'string' && hostname) {
      getSettings().then(async (settings) => {
        if (settings.hiddenFabSites.includes(hostname)) return;
        const next: Settings = {
          ...settings,
          hiddenFabSites: [...settings.hiddenFabSites, hostname],
        };
        const result = await saveSettings(next);
        // 保存成功才广播，失败静默（不影响页面主流程）
        if (result.ok) {
          postToSidePanel({ type: MessageType.SETTINGS_UPDATED, payload: next });
        }
      });
    }
  }
  return false;
});

/** 抓取图片 URL 并压缩为 data URL；失败（防盗链/无法解码/超限）返回 null 由调用方剔除 */
async function fetchImageAsDataUrl(url: string): Promise<string | null> {
  try {
    // fetch 同样支持 data:  scheme（页内内联图），统一走压缩链路
    const resp = await fetch(url, { credentials: 'include' });
    if (!resp.ok) return null;
    const blob = await resp.blob();
    return await blobToCompressedDataUrl(blob);
  } catch {
    return null;
  }
}

/** 采集页面上下文：标题/URL/选中文本 + content script 智能提取的正文与选区图片 */
async function collectPageContext(
  tab: chrome.tabs.Tab,
  selectionText: string,
  extraImageUrls: string[] = []
): Promise<PageContext> {
  const context: PageContext = {
    selection: selectionText || '',
    title: tab.title || '',
    url: tab.url || '',
  };
  const imageUrls: string[] = [...extraImageUrls];
  if (tab.id != null) {
    try {
      const resp: any = await chrome.tabs.sendMessage(tab.id, {
        type: MessageType.GET_PAGE_CONTEXT,
      });
      if (resp?.ok && resp?.context) {
        // 以 content script 归一化后的选中文字为准（保证能在正文中定位）
        if (resp.context.selection) context.selection = resp.context.selection;
        if (resp.context.text) context.text = resp.context.text;
        if (Array.isArray(resp.context.images)) {
          for (const u of resp.context.images) {
            if (typeof u === 'string' && u && !imageUrls.includes(u)) imageUrls.push(u);
          }
        }
      }
    } catch {
      // content script 未注入（如 chrome:// 页面），忽略
    }
  }
  // 图片统一抓回压缩为 data URL：避免防盗链/登录态导致视觉 API 直接拉取失败
  const limited = imageUrls.slice(0, MAX_IMAGES_PER_MESSAGE);
  const dataUrls = await Promise.all(limited.map(fetchImageAsDataUrl));
  const images = dataUrls.filter((u): u is string => !!u);
  if (images.length) context.images = images;
  return context;
}

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (!tab?.windowId) return;
  const isAsk = info.menuItemId === CONTEXT_MENU_ID;
  const isSummarize = info.menuItemId === CONTEXT_MENU_SUMMARIZE_ID;
  if (!isAsk && !isSummarize) return;

  if (isAsk) {
    // 右键图片时 info.srcUrl 即图片地址；右键选中文字时 srcUrl 为空
    await dispatchAskWithSelection(tab, info.selectionText || '', info.srcUrl ? [info.srcUrl] : []);
    return;
  }

  // 「总结当前页」：完整正文 + 打开面板自动发送
  const context = await collectPageContext(tab, info.selectionText || '');
  context.attachFullPage = true;
  // sidepanel 已打开时立即下发（否则只在 onConnect 时下发会导致已开面板收不到上下文）
  if (sidePanelPort) {
    postToSidePanel({ type: MessageType.SUMMARIZE_PAGE, payload: context });
  } else {
    pendingSummary = context;
  }
  await chrome.sidePanel.open({ windowId: tab.windowId });
});

/**
 * 「问 AI」统一入口：右键菜单与选中浮窗共用。
 * 先打开侧边栏，再采集上下文并缓/发 sidepanel（面板 connect 时补发）。
 * 顺序不可调换：浮窗经 sendMessage 带来的用户手势是瞬时的，
 * await 采集（bg→content 往返）后手势即失效，sidePanel.open() 会被拒绝。
 */
async function dispatchAskWithSelection(
  tab: chrome.tabs.Tab,
  selectionText: string,
  extraImageUrls: string[] = []
): Promise<void> {
  if (!tab?.windowId) return;
  await openSidePanel(tab.windowId);
  const context = await collectPageContext(tab, selectionText, extraImageUrls);
  if (sidePanelPort) {
    postToSidePanel({ type: MessageType.ASK_WITH_SELECTION, payload: context });
  } else {
    pendingContext = context;
  }
}

/**
 * 「翻译选中内容」统一入口：与「问 AI」同构（同样的手势时序约束）。
 */
async function dispatchTranslateSelection(
  tab: chrome.tabs.Tab,
  selectionText: string
): Promise<void> {
  if (!tab?.windowId) return;
  await openSidePanel(tab.windowId);
  const context = await collectPageContext(tab, selectionText);
  if (sidePanelPort) {
    postToSidePanel({ type: MessageType.TRANSLATE_TEXT, payload: context });
  } else {
    pendingTranslate = context;
  }
}

/** 打开侧边栏：手势失效等场景下静默失败（上下文已缓存，面板稍后手动打开时补发） */
async function openSidePanel(windowId: number): Promise<void> {
  try {
    await chrome.sidePanel.open({ windowId });
  } catch {
    // 静默
  }
}

// ---------------------------------------------------------------------------
// Side Panel 连接
// ---------------------------------------------------------------------------
chrome.action.onClicked.addListener(async (tab) => {
  await chrome.sidePanel.open({ windowId: tab.windowId });
});

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'sidepanel') return;
  sidePanelPort = port;
  // 通知所有 content script：side panel 已打开，隐藏 FAB
  chrome.storage.local.set({ side_panel_open: true });

  port.onMessage.addListener((message: ExtensionMessage) =>
    handleSidePanelMessage(message, port)
  );
  port.onDisconnect.addListener(() => {
    // 仅当断开的就是当前端口时才置空，避免重连后旧端口的 onDisconnect 把新端口引用覆盖掉
    if (sidePanelPort === port) {
      sidePanelPort = null;
    }
    // 通知所有 content script：side panel 已关闭，恢复 FAB
    chrome.storage.local.set({ side_panel_open: false });
  });

  // 若有缓存的右键上下文/总结请求，连接建立后下发
  if (pendingContext) {
    postToSidePanel({ type: MessageType.ASK_WITH_SELECTION, payload: pendingContext });
    pendingContext = null;
  }
  if (pendingSummary) {
    postToSidePanel({ type: MessageType.SUMMARIZE_PAGE, payload: pendingSummary });
    pendingSummary = null;
  }
  if (pendingTranslate) {
    postToSidePanel({ type: MessageType.TRANSLATE_TEXT, payload: pendingTranslate });
    pendingTranslate = null;
  }
});

async function handleSidePanelMessage(message: ExtensionMessage, port: chrome.runtime.Port) {
  switch (message.type) {
    case MessageType.SEND_MESSAGE:
      await handleSendMessage(message.payload, port);
      break;

    case MessageType.STOP_GENERATION:
      currentAbort?.abort();
      break;

    case MessageType.CHECK_STATUS: {
      const settings = await getSettings();
      const ready = isReady(settings);
      postToSidePanel({
        type: MessageType.STATUS_UPDATE,
        payload: { status: ready ? 'ready' : 'unconfigured' },
      });
      break;
    }

    case MessageType.GET_SETTINGS: {
      const settings = await getSettings();
      port.postMessage({ type: MessageType.SETTINGS_UPDATED, payload: settings });
      break;
    }

    case MessageType.SAVE_SETTINGS: {
      // 兜底规范化：补齐 uid、迁移 model 到 uid 格式（防御旧版本 sidepanel 或异常数据）
      const settings: Settings = normalizeModelIdentifiers({
        ...DEFAULT_SETTINGS,
        ...(message.payload || {}),
      });
      const result = await saveSettings(settings);
      if (!result.ok) {
        // 保存失败（如存储配额超限）：明确回传错误，前端据此提示并回滚，避免"没反应"
        postToPort(port, {
          type: MessageType.SETTINGS_SAVE_ERROR,
          payload: { message: result.error },
        });
        break;
      }
      port.postMessage({ type: MessageType.SETTINGS_UPDATED, payload: settings });
      // 保存后重新评估就绪状态
      const ready = isReady(settings);
      postToSidePanel({
        type: MessageType.STATUS_UPDATE,
        payload: { status: ready ? 'ready' : 'unconfigured' },
      });
      break;
    }

    case MessageType.FETCH_MODELS: {
      const { baseUrl, apiKey } = message.payload || {};
      // 若未传配置则用全局默认值（已传字段优先），合并后再拉取
      let url: string = baseUrl || '';
      let key: string = apiKey || '';
      if (!url || !key) {
        const config = resolveModelConfig(await getSettings());
        url = url || config.baseUrl;
        key = key || config.apiKey;
      }
      const result = await fetchModels(url, key);
      port.postMessage({ type: MessageType.MODELS_RESULT, payload: result });
      break;
    }

    case MessageType.GET_TAB_CONTEXT: {
      // 「附加当前页」：找到 sidepanel 所在窗口的活动标签页，取其页面上下文
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      const context = tab ? await collectPageContext(tab, '') : null;
      port.postMessage({ type: MessageType.TAB_CONTEXT_RESULT, payload: context });
      break;
    }

    case MessageType.TEST_CONNECTION: {
      const { baseUrl, apiKey } = message.payload || {};
      // 仅验证连通性：不回传模型列表（拉取模型是独立功能 FETCH_MODELS）
      const result = await pingConnection(baseUrl, apiKey);
      if (result.error) {
        postToSidePanel({
          type: MessageType.STATUS_UPDATE,
          payload: { status: 'error', message: result.error },
        });
      } else {
        postToSidePanel({
          type: MessageType.STATUS_UPDATE,
          payload: { status: 'connected' },
        });
      }
      port.postMessage({ type: MessageType.TEST_RESULT, payload: result });
      break;
    }
  }
}

// ---------------------------------------------------------------------------
// 设置读写
// ---------------------------------------------------------------------------
/** uuidv4 形状检测：识别"把 uid 误存成模型 id"的幽灵数据 */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * 模型标识迁移（幂等）：
 * - 旧数据模型没有 uid（或为纯字符串）→ 补 uuid；id 允许重复，靠 uid 区分实例
 * - settings.model 从旧 id 格式迁移到 uid 格式（按 uid 优先、按 id 兜底）
 * - 清理幽灵模型：历史 bug 曾把激活模型的 uid 当成模型 id 追加进列表
 */
function normalizeModelIdentifiers(settings: Settings): Settings {
  const savedModels: SavedModel[] = (settings.savedModels || []).map((m: any) => {
    const sm: SavedModel = typeof m === 'string' ? { uid: uuidv4(), id: m } : { uid: uuidv4(), id: '', ...m };
    if (!sm.uid) sm.uid = uuidv4();
    if (!sm.id) sm.id = '';
    return sm;
  });
  // 幽灵模型判定：id 形如 uuid 且恰好等于某条目的 uid（或当前激活值）。
  // 真实模型 id 与内部 uuid 相同的概率为零，命中即为误存产物，直接剔除
  const uidSet = new Set(savedModels.map((m) => m.uid));
  const pruned = savedModels.filter(
    (m) => !(UUID_RE.test(m.id) && (m.id === settings.model || uidSet.has(m.id)))
  );
  let model = settings.model;
  if (model) {
    const byUid = pruned.find((m) => m.uid === model);
    if (!byUid) {
      const byId = pruned.find((m) => m.id === model);
      model = byId ? byId.uid : '';
    }
  }
  return { ...settings, savedModels: pruned, model };
}

async function getSettings(): Promise<Settings> {
  return new Promise((resolve) => {
    chrome.storage.local.get([STORAGE_KEYS.SETTINGS], (result) => {
      const settings: Settings = {
        ...DEFAULT_SETTINGS,
        ...(result[STORAGE_KEYS.SETTINGS] || {}),
      };
      // 迁移：旧数据没有 savedModels → 补空数组
      if (!Array.isArray(settings.savedModels)) settings.savedModels = [];
      // 迁移：旧的 string[] 结构 → SavedModel[]（uid 由 normalizeModelIdentifiers 补）
      settings.savedModels = (settings.savedModels as any[]).map((m) =>
        typeof m === 'string' ? { id: m } : m
      );
      // 迁移：旧版激活模型按 id 存储、不在 savedModels 中 → 自动补入。
      // settings.model 现在存 uid：必须先按 uid 匹配再按 id 兜底，否则每次读取
      // 都会误判"激活模型不在列表"而追加一个 id 为 uid 的幽灵模型（即列表里的 "9c51d7d..."）；
      // model 为 uuid 形状且查无条目 = 悬空引用，不补入（normalize 会清空激活态）
      if (
        settings.model &&
        !settings.savedModels.some((m) => m.uid === settings.model || m.id === settings.model)
      ) {
        if (!UUID_RE.test(settings.model)) {
          settings.savedModels = [...settings.savedModels, { id: settings.model, uid: uuidv4() }];
        }
      }
      // 迁移：旧数据没有 hiddenFabSites → 补空数组
      if (!Array.isArray(settings.hiddenFabSites)) settings.hiddenFabSites = [];
      // 迁移：pageContextMode 语义演进
      // - 旧值 'page'（选中+正文）→ 'full'；'selection' 语义不变（仅片段）保留
      // - 更旧的 includePageText 开关 → true:'full' / false:'window'（新默认）
      const raw = (result[STORAGE_KEYS.SETTINGS] || {}) as Omit<Partial<Settings>, 'pageContextMode'> & {
        includePageText?: boolean;
        pageContextMode?: string; // 可能是已废弃的旧值（如 'page'），故用 string 接收
      };
      if (raw.pageContextMode === 'page') {
        settings.pageContextMode = 'full';
      } else if (!raw.pageContextMode) {
        settings.pageContextMode = raw.includePageText ? 'full' : 'window';
      }
      delete (settings as any).includePageText;
      // 最后统一补 uid 并把 model 迁移到 uid 格式
      resolve(normalizeModelIdentifiers(settings));
    });
  });
}

async function saveSettings(settings: Settings): Promise<{ ok: boolean; error?: string }> {
  try {
    await chrome.storage.local.set({ [STORAGE_KEYS.SETTINGS]: settings });
    return { ok: true };
  } catch (e: any) {
    // Chrome 存储配额：单条 key 上限 8KB（QUOTA_BYTES_PER_ITEM）、总量 10MB（QUOTA_BYTES）。
    // 超限时 set() 会 reject，若不加处理则上层静默失败，前端表现为"点了没反应"。
    const raw = String(e?.message || e || '');
    const message = /quota/i.test(raw)
      ? '存储空间不足（Chrome 存储配额限制：单条配置上限 8KB / 总容量 10MB），请减少模型数量或清理对话历史'
      : `保存失败：${raw}`;
    return { ok: false, error: message };
  }
}

/** 解析当前激活模型实际使用的配置：模型级的 baseUrl/apiKey 优先，其次全局配置 */
function resolveModelConfig(settings: Settings): { baseUrl: string; apiKey: string } {
  // model 存的是 uid；找不到时回退按 id 匹配（兜底旧数据）
  const active =
    settings.savedModels.find((m) => m.uid === settings.model) ||
    settings.savedModels.find((m) => m.id === settings.model);
  const baseUrl = active?.baseUrl || settings.baseUrl || '';
  const apiKey = active?.apiKey || settings.apiKey || '';
  return { baseUrl, apiKey };
}

function isReady(settings: Settings): boolean {
  const { baseUrl, apiKey } = resolveModelConfig(settings);
  return !!(baseUrl && apiKey && settings.model);
}

/**
 * 连通性测试：只确认端点可达 + 鉴权有效，统计模型数量但绝不回传列表。
 * 与 fetchModels（拉取模型）职责分离。
 */
async function pingConnection(
  baseUrl: string,
  apiKey: string
): Promise<{ ok: boolean; error?: string; modelCount?: number }> {
  if (!baseUrl) return { ok: false, error: '请先填写 base_url' };
  try {
    const url = `${baseUrl.replace(/\/+$/, '')}/models`;
    const resp = await fetch(url, {
      headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
    });
    if (!resp.ok) return { ok: false, error: `HTTP ${resp.status}` };
    const data = await resp.json().catch(() => null);
    const modelCount = Array.isArray(data?.data) ? data.data.length : undefined;
    return { ok: true, modelCount };
  } catch (e: any) {
    return { ok: false, error: e?.message || '请求失败' };
  }
}

async function fetchModels(
  baseUrl: string,
  apiKey: string
): Promise<{ models?: string[]; error?: string }> {  if (!baseUrl) return { error: '请先填写 base_url' };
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
async function handleSendMessage(
  payload: { text: string; images?: string[]; history?: HistoryEntry[] },
  port: chrome.runtime.Port
) {
  const settings = await getSettings();
  const { baseUrl, apiKey } = resolveModelConfig(settings);
  // settings.model 存的是 uid，必须解析出真实模型名再发往上游
  const active =
    settings.savedModels.find((m) => m.uid === settings.model) ||
    settings.savedModels.find((m) => m.id === settings.model);
  const modelId = active?.id || '';
  if (!baseUrl || !apiKey || !modelId) {
    postToPort(port, {
      type: MessageType.RECEIVE_REPLY_ERROR,
      payload: { message: '请先在设置中配置 base_url / api_key / model' },
    });
    return;
  }

  const messages = buildMessages(payload.text, payload.images, payload.history);
  const url = `${baseUrl.replace(/\/+$/, '')}/chat/completions`;

  currentAbort = new AbortController();
  let full = '';
  let reasoningFull = '';

  try {
    const resp = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: modelId,
        messages,
        stream: true,
      }),
      signal: currentAbort.signal,
    });

    if (!resp.ok || !resp.body) {
      const errText = await resp.text().catch(() => '');
      postToPort(port, {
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
          const { reasoning, content } = parseThinking(full);
          postToPort(port, {
            type: MessageType.RECEIVE_REPLY_DONE,
            payload: { content, reasoning: reasoningFull || reasoning },
          });
          return;
        }
        try {
          const json = JSON.parse(data);
          const delta = json?.choices?.[0]?.delta;
          const deltaContent: string = delta?.content || '';
          const deltaReasoning: string = delta?.reasoning_content || delta?.reasoning || '';

          let contentChanged = false;
          if (deltaContent) {
            full += deltaContent;
            contentChanged = true;
          }
          if (deltaReasoning) {
            reasoningFull += deltaReasoning;
            contentChanged = true;
          }
          if (contentChanged) {
            const { reasoning, content } = parseThinking(full);
            postToPort(port, {
              type: MessageType.RECEIVE_REPLY_CHUNK,
              payload: {
                content: content,
                reasoning: reasoningFull || reasoning,
                done: false,
              },
            });
          }
        } catch {
          // 忽略无法解析的行（心跳、注释等）
        }
      }
    }
    // 流自然结束（未收到 [DONE]）
    const { reasoning, content } = parseThinking(full);
    postToPort(port, {
      type: MessageType.RECEIVE_REPLY_DONE,
      payload: { content, reasoning: reasoningFull || reasoning },
    });
  } catch (e: any) {
    if (e?.name === 'AbortError') {
      // 用户主动停止：以已累积内容作为最终结果
      const { reasoning, content } = parseThinking(full);
      postToPort(port, {
        type: MessageType.RECEIVE_REPLY_DONE,
        payload: { content, reasoning: reasoningFull || reasoning },
      });
    } else {
      postToPort(port, {
        type: MessageType.RECEIVE_REPLY_ERROR,
        payload: { message: e?.message || '请求失败' },
      });
    }
  } finally {
    currentAbort = null;
  }
}

/**
 * 从累积内容中提取思考过程（ 标签）。
 * 无标签时原样返回；仅有开标签（流式中）时 content 为空；闭合后分离。
 */
function parseThinking(raw: string): { reasoning: string; content: string } {
  const thinkStart = raw.indexOf('<think>');
  if (thinkStart === -1) {
    return { reasoning: '', content: raw };
  }
  const contentStart = thinkStart + 7; // '<think>'.length
  const thinkEnd = raw.indexOf('</think>', contentStart);
  if (thinkEnd === -1) {
    // 仍在思考中（闭合标签尚未到达）
    return { reasoning: raw.slice(contentStart), content: '' };
  }
  return {
    reasoning: raw.slice(contentStart, thinkEnd),
    content: raw.slice(thinkEnd + 8), // '</think>'.length
  };
}

/**
 * 拼装 OpenAI messages：system + 历史 + 当前问题。
 * 网页上下文已在 sidepanel 发送前由 shared/context-format 烘焙进 text 与历史，
 * background 不再做二次拼接。
 * 带图片时 user 消息使用 vision content 数组；纯文本保持 string（兼容纯文本模型）。
 */
type ApiContent =
  | string
  | (
      | { type: 'text'; text: string }
      | { type: 'image_url'; image_url: { url: string } }
    )[];

function toApiContent(text: string, images?: string[]): ApiContent {
  if (!images || !images.length) return text;
  return [
    { type: 'text', text },
    ...images.map((url) => ({ type: 'image_url' as const, image_url: { url } })),
  ];
}

function buildMessages(
  text: string,
  images: string[] | undefined,
  history: HistoryEntry[] | undefined
): { role: string; content: ApiContent }[] {
  const messages: { role: string; content: ApiContent }[] = [
    { role: 'system', content: SYSTEM_PROMPT },
  ];

  if (history && history.length) {
    for (const m of history) {
      messages.push({ role: m.role, content: toApiContent(m.content, m.images) });
    }
  }

  messages.push({ role: 'user', content: toApiContent(text, images) });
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

function postToPort(port: chrome.runtime.Port, message: ExtensionMessage) {
  try {
    port.postMessage(message);
  } catch {
    // 端口已断开，忽略
  }
}

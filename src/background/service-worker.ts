import { CONTEXT_MENU_ID, CONTEXT_MENU_SUMMARIZE_ID, STORAGE_KEYS } from '../shared/constants.ts';
import { applySettingsPatch, isReady, normalizeSettings, resolveModelConfig } from '../shared/settings.ts';
import { MessageType, type ExtensionMessage, type Settings, type SettingsPatch } from '../shared/types.ts';
import { listModels, streamReply, type Reply } from './openai.ts';
import { collectPageContext } from './page-context.ts';

interface Panel {
  port: chrome.runtime.Port;
  initialized?: boolean;
  windowId?: number;
  generation?: { requestId?: string; controller: AbortController; reply: Reply };
}

const panels = new Set<Panel>();
const pendingActions = new Map<number, ExtensionMessage[]>();

function post(panel: Panel, message: ExtensionMessage): boolean {
  if (!panels.has(panel)) return false;
  try {
    panel.port.postMessage(message);
    return true;
  } catch {
    // 面板可能在异步操作期间关闭，onDisconnect 负责清理该端口。
    return false;
  }
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

// 设置的读、合并、落盘在同一个队列里，切换模型和隐藏站点也走这条路径。
let writes = Promise.resolve();

async function readSettings(): Promise<Settings> {
  const values = await chrome.storage.local.get([STORAGE_KEYS.SETTINGS]);
  return normalizeSettings(values[STORAGE_KEYS.SETTINGS]);
}

function postStatus(panel: Panel, settings: Settings) {
  post(panel, {
    type: MessageType.STATUS_UPDATE,
    payload: { status: isReady(settings) ? 'ready' : 'unconfigured' },
  });
}

function saveSettings(
  patch: SettingsPatch,
  sender: Panel,
  requestId?: string
) {
  writes = writes.then(async () => {
    const current = await readSettings();
    const settings = applySettingsPatch(current, patch);
    await chrome.storage.local.set({ [STORAGE_KEYS.SETTINGS]: settings });
    for (const panel of panels) {
      if (panel !== sender && !panel.initialized) continue;
      post(panel, {
        type: MessageType.SETTINGS_UPDATED,
        requestId: panel === sender ? requestId : undefined,
        payload: settings,
      });
      postStatus(panel, settings);
    }
  }).catch((error) => {
    const detail = errorMessage(error);
    const message = /quota/i.test(detail)
      ? '扩展的本地存储空间不足，请清理部分对话后重试'
      : `保存失败：${detail}`;
    post(sender, { type: MessageType.SETTINGS_SAVE_ERROR, requestId, payload: { message } });
  });
  return writes;
}

// 右键菜单与选中工具条共用同一条路径。open 必须在用户手势内、采集网页之前调用。
chrome.runtime.onInstalled.addListener(() => {
  // 由浏览器处理工具栏点击，侧栏打开过程无需等待 worker 唤醒。
  void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch((error) => {
    console.warn('[AI Sidebar] 无法注册工具栏打开侧栏行为', error);
  });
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

function openPanel(windowId: number) {
  void chrome.sidePanel.open({ windowId }).catch(() => {
    // 手势已失效时，用户手动打开面板仍可接收该窗口的待处理操作。
  });
}

async function runPageAction(
  tab: chrome.tabs.Tab,
  type: MessageType,
  selection: string,
  imageUrl?: string
) {
  openPanel(tab.windowId);
  // 先占位再并行采集，避免图片下载耗时改变用户划词顺序。
  const queue = pendingActions.get(tab.windowId) ?? [];
  const action: ExtensionMessage = { type };
  queue.push(action);
  pendingActions.set(tab.windowId, queue);
  const context = await collectPageContext(tab, selection, imageUrl ? [imageUrl] : []);
  if (type === MessageType.SUMMARIZE_PAGE) context.attachFullPage = true;
  action.payload = context;
  deliverActions(tab.windowId);
}

function deliverActions(windowId: number) {
  const queue = pendingActions.get(windowId);
  const panel = [...panels].reverse().find(p => p.windowId === windowId);
  if (!queue || !panel) return;
  while (queue[0]?.payload && post(panel, queue[0])) queue.shift();
  if (!queue.length) pendingActions.delete(windowId);
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (!tab) return;
  if (info.menuItemId === CONTEXT_MENU_ID) {
    void runPageAction(tab, MessageType.ASK_WITH_SELECTION, info.selectionText || '', info.srcUrl);
  } else if (info.menuItemId === CONTEXT_MENU_SUMMARIZE_ID) {
    void runPageAction(tab, MessageType.SUMMARIZE_PAGE, info.selectionText || '');
  }
});

chrome.runtime.onMessage.addListener(({ type, payload }, sender, respond) => {
  const tab = sender.tab;
  if (!tab) return;
  switch (type) {
    case MessageType.GET_PANEL_STATE:
      // Chromium 有时将侧栏文档的窗口 ID 报为 -1。优先用已绑定窗口的端口，重连时再查询浏览器。
      if (hasPanel(tab.windowId)) {
        respond({ open: true });
        return;
      }
      void chrome.runtime.getContexts({ contextTypes: ['SIDE_PANEL'], windowIds: [tab.windowId] })
        .then(contexts => respond({ open: contexts.length > 0 }))
        .catch(() => respond({ open: hasPanel(tab.windowId) }));
      return true;
    case MessageType.OPEN_SIDEPANEL:
      openPanel(tab.windowId);
      break;
    case MessageType.ASK_SELECTION:
    case MessageType.TRANSLATE_SELECTION: {
      const selection = payload?.selection;
      if (typeof selection !== 'string' || !selection) return;
      const action = type === MessageType.ASK_SELECTION
        ? MessageType.ASK_WITH_SELECTION : MessageType.TRANSLATE_TEXT;
      void runPageAction(tab, action, selection);
      break;
    }
  }
});

// 面板是扩展文档。通过 documentId 绑定所属窗口，避免切换焦点后误读别的标签页。
async function panelWindow(port: chrome.runtime.Port): Promise<number | undefined> {
  const { tab, documentId } = port.sender ?? {};
  if (tab) return tab.windowId;
  if (documentId) {
    const [context] = await chrome.runtime.getContexts({ documentIds: [documentId] });
    if (context?.windowId >= 0) return context.windowId;
  }
  return (await chrome.windows.getCurrent()).id;
}

function hasPanel(windowId: number) {
  return [...panels].some(panel => panel.windowId === windowId);
}

async function notifyPanelState(windowId: number) {
  const tabs = await chrome.tabs.query({ windowId }).catch(() => []);
  const open = hasPanel(windowId);
  for (const tab of tabs) {
    if (tab.id == null) continue;
    // 浏览器内部页面、尚未注入的页面和已关闭的标签页没有接收端。
    void chrome.tabs.sendMessage(tab.id, { type: MessageType.PANEL_STATE, open }).catch(() => {});
  }
}

async function initializePanel(panel: Panel) {
  // 先定位窗口再读取配置，定位期间其他窗口的保存也要包含在首份设置里。
  const windowId = panel.port.name === 'sidepanel' ? await panelWindow(panel.port).catch(() => undefined) : undefined;
  const settings = await writes.then(readSettings);
  if (!post(panel, { type: MessageType.SETTINGS_UPDATED, payload: settings })) return;
  panel.initialized = true;
  if (windowId == null) return;
  panel.windowId = windowId;
  void notifyPanelState(windowId);
  deliverActions(windowId);
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'sidepanel' && port.name !== 'options') return;
  const panel: Panel = { port };
  panels.add(panel);
  port.onMessage.addListener((message: ExtensionMessage) => handleMessage(panel, message));
  port.onDisconnect.addListener(() => {
    panels.delete(panel);
    panel.generation?.controller.abort();
    if (panel.windowId != null) void notifyPanelState(panel.windowId);
  });
});

async function handleMessage(panel: Panel, message: ExtensionMessage) {
  const { type, requestId, payload } = message;
  switch (type) {
    case MessageType.GET_SETTINGS:
    case MessageType.CHECK_STATUS:
      try {
        if (type === MessageType.GET_SETTINGS) await initializePanel(panel);
        else postStatus(panel, await writes.then(readSettings));
      } catch (error) {
        post(panel, {
          type: MessageType.STATUS_UPDATE,
          payload: { status: 'error', message: `读取设置失败：${errorMessage(error)}` },
        });
      }
      break;
    case MessageType.SAVE_SETTINGS:
      return saveSettings(payload, panel, requestId);
    case MessageType.FETCH_MODELS:
    case MessageType.TEST_CONNECTION: {
      const testing = type === MessageType.TEST_CONNECTION;
      const resultType = testing ? MessageType.TEST_RESULT : MessageType.MODELS_RESULT;
      try {
        const catalog = await listModels(payload ?? {});
        post(panel, {
          type: resultType,
          requestId,
          payload: testing ? { ok: true, modelCount: catalog.models.length } : catalog,
        });
      } catch (cause) {
        const error = errorMessage(cause);
        post(panel, { type: resultType, requestId, payload: testing ? { ok: false, error } : { error } });
      }
      break;
    }
    case MessageType.GET_TAB_CONTEXT: {
      const windowId = panel.windowId ?? await panelWindow(panel.port).catch(() => undefined);
      const [tab] = windowId == null ? [] : await chrome.tabs.query({ active: true, windowId }).catch(() => []);
      const context = tab ? await collectPageContext(tab, '') : null;
      post(panel, { type: MessageType.TAB_CONTEXT_RESULT, requestId, payload: context?.text ? context : null });
      break;
    }
    case MessageType.SEND_MESSAGE:
      return generate(panel, message);
    case MessageType.STOP_GENERATION:
      if (!requestId || requestId === panel.generation?.requestId) stopGeneration(panel);
      break;
  }
}

function stopGeneration(panel: Panel) {
  const current = panel.generation;
  if (!current) return;
  panel.generation = undefined;
  current.controller.abort();
  post(panel, {
    type: MessageType.RECEIVE_REPLY_DONE,
    requestId: current.requestId,
    payload: current.reply,
  });
}

async function generate(panel: Panel, { requestId, payload }: ExtensionMessage) {
  stopGeneration(panel);
  // 先登记再读设置，首次收到内容之前也能停止。
  const controller = new AbortController();
  const generation = { requestId, controller, reply: { content: '', reasoning: '' } };
  panel.generation = generation;
  try {
    const settings = await writes.then(readSettings);
    controller.signal.throwIfAborted();
    if (!isReady(settings)) throw new Error('请先在设置中填写 API 地址、API Key 并选择模型');
    const config = resolveModelConfig(settings);
    for await (const reply of streamReply(config, payload, controller.signal)) {
      if (controller.signal.aborted) return;
      generation.reply = reply;
      post(panel, { type: MessageType.RECEIVE_REPLY_CHUNK, requestId, payload: { ...reply, done: false } });
    }
    if (!controller.signal.aborted) {
      post(panel, { type: MessageType.RECEIVE_REPLY_DONE, requestId, payload: generation.reply });
    }
  } catch (error) {
    if (!controller.signal.aborted) {
      post(panel, { type: MessageType.RECEIVE_REPLY_ERROR, requestId, payload: { message: errorMessage(error) } });
    }
  } finally {
    if (panel.generation === generation) panel.generation = undefined;
  }
}

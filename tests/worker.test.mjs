import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { build } from 'esbuild';
import { STORAGE_KEYS } from '../src/shared/constants.ts';

// Node 的类型剥离不包含 enum 转换。在内存中打包真实入口，再通过模拟端口驱动它。
const bundle = await build({
  entryPoints: ['src/background/service-worker.ts'], bundle: true, format: 'esm', write: false,
});

function event() {
  return { addListener(listener) { this.emit = listener; } };
}

const key = STORAGE_KEYS.SETTINGS;
const storage = {};
globalThis.chrome = {
  runtime: {
    onInstalled: event(), onConnect: event(), onMessage: event(),
    getContexts: async ({ documentIds }) => [{ windowId: Number(documentIds[0]) }],
  },
  storage: { local: {
    get: async () => structuredClone(storage),
    set: async (patch) => Object.assign(storage, structuredClone(patch)),
  } },
  contextMenus: { onClicked: event() },
  sidePanel: { open: async () => {}, setPanelBehavior: async () => {} },
  tabs: {
    query: async ({ windowId }) => [{ id: windowId, title: 'tab' }],
    sendMessage: async (id) => ({ ok: true, context: { text: 'page ' + id } }),
  },
};
await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));

test.beforeEach(() => {
  storage[key] = {
    model: 'chat', savedModels: ['chat', 'other'], baseUrl: 'https://saved.test/v1', apiKey: 'saved',
  };
});

function connect(t, windowId = 1, name = 'sidepanel') {
  const replies = [];
  const port = {
    name, sender: { documentId: String(windowId) },
    onMessage: event(), onDisconnect: event(), postMessage: (msg) => replies.push(msg),
  };
  chrome.runtime.onConnect.emit(port);
  const disconnect = () => port.onDisconnect.emit();
  t.after(disconnect);
  const send = (type, requestId, payload) => port.onMessage.emit({ type, requestId, payload });
  return { send, replies, disconnect };
}

test('并发保存按落盘顺序回执，切模型、改 Key 和隐藏站点保留彼此的修改', async (t) => {
  const a = connect(t);
  const b = connect(t, 2);
  await Promise.all([a.send('GET_SETTINGS'), b.send('GET_SETTINGS')]);
  const model = b.replies[0].payload.savedModels[1].uid;
  const gate = Promise.withResolvers();
  const set = chrome.storage.local.set;
  t.mock.method(chrome.storage.local, 'set', async (patch) => {
    await gate.promise;
    await set(patch);
  });
  const save = a.send('SAVE_SETTINGS', 'key', { apiKey: 'new-key' });
  const hide = b.send('SAVE_SETTINGS', 'sites', { hiddenFabSites: ['site.test'] });
  const select = b.send('SAVE_SETTINGS', 'model', { model });
  await setImmediate();
  assert.equal(a.replies.length, 1);
  gate.resolve();
  await Promise.all([save, hide, select]);
  assert.equal(storage[key].apiKey, 'new-key');
  assert.equal(storage[key].model, model);
  assert.deepEqual(storage[key].hiddenFabSites, ['site.test']);
  assert.deepEqual(a.replies.map((m) => m.requestId).filter(Boolean), ['key']);
  assert.deepEqual(b.replies.map((m) => m.requestId).filter(Boolean), ['sites', 'model']);
  assert.deepEqual(a.replies.findLast((m) => m.type === 'SETTINGS_UPDATED').payload, storage[key]);
});

test('存储失败只向发起者报错，重试可成功', async (t) => {
  const panel = connect(t);
  t.mock.method(chrome.storage.local, 'set', async () => { throw new Error('QUOTA_BYTES'); }, { times: 1 });
  await panel.send('SAVE_SETTINGS', 'failed', { apiKey: 'lost' });
  const [failure] = panel.replies;
  assert.equal(failure.type, 'SETTINGS_SAVE_ERROR');
  assert.equal(failure.requestId, 'failed');
  assert.doesNotMatch(failure.payload.message, /8\s*KB/i);
  assert.equal(storage[key].apiKey, 'saved');
  await panel.send('SAVE_SETTINGS', 'retry', { apiKey: 'ok' });
  assert.equal(storage[key].apiKey, 'ok');
});

test('测试和拉取只使用当前草稿，空 Key 也不会发送已保存的 Key', async (t) => {
  const panel = connect(t);
  const requests = t.mock.method(globalThis, 'fetch', async () => Response.json({ data: [{ id: 'm' }] }));
  const draft = { baseUrl: 'https://draft.test/v1/', apiKey: '' };
  await panel.send('FETCH_MODELS', 'fetch', draft);
  await panel.send('TEST_CONNECTION', 'test', { ...draft, apiKey: 'draft' });
  await panel.send('FETCH_MODELS', 'empty', { ...draft, baseUrl: '' });
  const [fetch, check] = requests.mock.calls;
  assert.equal(requests.mock.callCount(), 2);
  assert.equal(fetch.arguments[0], 'https://draft.test/v1/models');
  assert.equal(fetch.arguments[1].headers.Authorization, undefined);
  assert.equal(check.arguments[1].headers.Authorization, 'Bearer draft');
  assert.deepEqual(panel.replies[0], { type: 'MODELS_RESULT', requestId: 'fetch', payload: { models: ['m'] } });
  assert.deepEqual(panel.replies[1], { type: 'TEST_RESULT', requestId: 'test', payload: { ok: true, modelCount: 1 } });
  assert.equal(panel.replies[2].requestId, 'empty');
  assert.ok(panel.replies[2].payload.error);
});

test('右键先开面板再采集，仅在对应窗口读取设置后下发，受限页面返回空结果', async (t) => {
  const other = connect(t, 2);
  await other.send('GET_SETTINGS');
  const sequence = [];
  t.mock.method(chrome.sidePanel, 'open', async () => sequence.push('open'));
  t.mock.method(chrome.tabs, 'sendMessage', async (id) => {
    sequence.push(id);
    if (id === 2) throw new Error('restricted page');
    return { ok: true, context: { text: 'page ' + id } };
  });
  chrome.contextMenus.onClicked.emit({ menuItemId: 'summarize-page' }, { windowId: 1, id: 1 });
  assert.deepEqual(sequence, ['open', 1]);
  await setImmediate();
  const panel = connect(t);
  assert.equal(panel.replies.length, 0);
  await panel.send('GET_SETTINGS');
  assert.deepEqual(panel.replies.map((r) => r.type), ['SETTINGS_UPDATED', 'SUMMARIZE_PAGE']);
  assert.equal(panel.replies[1].payload.text, 'page 1');
  assert.equal(other.replies.length, 1);
  await other.send('GET_TAB_CONTEXT', 'tab');
  assert.deepEqual(other.replies[1], { type: 'TAB_CONTEXT_RESULT', requestId: 'tab', payload: null });
});

function packet(delta) {
  return 'data: ' + JSON.stringify({ choices: [{ delta }] });
}

test('SSE 按 UTF-8 拼接，保留没有末尾换行的正文与推理，发送真实模型名', async (t) => {
  const panel = connect(t);
  const data = packet({ reasoning_content: '分析' }) + '\r\n\r\n' + packet({ content: '答案' });
  const bytes = new TextEncoder().encode(data);
  const requests = t.mock.method(globalThis, 'fetch', async () => new Response(new ReadableStream({
    start(controller) {
      for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
      controller.close();
    },
  })));
  await panel.send('SEND_MESSAGE', 'chat-id', { text: 'hi' });
  const request = JSON.parse(requests.mock.calls[0].arguments[1].body);
  assert.equal(request.model, 'chat');
  assert.equal(request.messages.at(-1).content, 'hi');
  assert.deepEqual(panel.replies.map((r) => r.type), ['RECEIVE_REPLY_CHUNK', 'RECEIVE_REPLY_CHUNK', 'RECEIVE_REPLY_DONE']);
  assert.ok(panel.replies.every((r) => r.requestId === 'chat-id'));
  assert.deepEqual(panel.replies.at(-1).payload, { content: '答案', reasoning: '分析' });
});

test('HTTP 错误、流内错误和空响应都显式结束为错误', async (t) => {
  const panel = connect(t);
  const responses = [
    Response.json({ error: { message: 'invalid model' } }, { status: 400 }),
    new Response('data: {"error":{"message":"busy"}}'),
    new Response('data: [DONE]'),
  ];
  t.mock.method(globalThis, 'fetch', async () => responses.shift());
  for (const [index, error] of [/400.*invalid model/, /busy/, /没有返回内容/].entries()) {
    await panel.send('SEND_MESSAGE', String(index), { text: 'hi' });
    assert.equal(panel.replies[index].type, 'RECEIVE_REPLY_ERROR');
    assert.equal(panel.replies[index].requestId, String(index));
    assert.match(panel.replies[index].payload.message, error);
  }
});

test('首块前停止、过期停止和端口断开只影响所属请求', async (t) => {
  const a = connect(t);
  const b = connect(t, 2);
  const requests = t.mock.method(globalThis, 'fetch', async (_, { signal }) => new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(packet({ content: 'partial' }) + '\n'));
      signal.addEventListener('abort', () => controller.error(signal.reason));
    },
  })));
  const aborted = a.send('SEND_MESSAGE', 'first', { text: 'first' });
  await a.send('STOP_GENERATION', 'first');
  await aborted;
  assert.equal(requests.mock.callCount(), 0);
  assert.equal(a.replies[0].type, 'RECEIVE_REPLY_DONE');
  const second = a.send('SEND_MESSAGE', 'second', { text: 'second' });
  const parallel = b.send('SEND_MESSAGE', 'parallel', { text: 'parallel' });
  await setImmediate();
  await a.send('STOP_GENERATION', 'first');
  assert.equal(a.replies.at(-1).type, 'RECEIVE_REPLY_CHUNK');
  b.disconnect();
  await parallel;
  assert.equal(requests.mock.calls[0].arguments[1].signal.aborted, false);
  await a.send('STOP_GENERATION', 'second');
  await second;
  assert.equal(a.replies.length, 3);
  assert.equal(a.replies[2].requestId, 'second');
  assert.equal(a.replies[2].payload.content, 'partial');
  assert.equal(b.replies.length, 1);
});

test('旧请求被替换后，延迟到达的结果和清理都不会影响新请求', async (t) => {
  const panel = connect(t);
  const late = Promise.withResolvers();
  const requests = t.mock.method(globalThis, 'fetch', (_, { signal }) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason));
  }));
  requests.mock.mockImplementationOnce(() => late.promise);
  const first = panel.send('SEND_MESSAGE', 'old', { text: 'first' });
  await setImmediate();
  const second = panel.send('SEND_MESSAGE', 'new', { text: 'second' });
  await setImmediate();
  late.resolve(new Response(packet({ content: 'late' })));
  await first;
  await panel.send('STOP_GENERATION', 'new');
  await second;
  assert.deepEqual(panel.replies.map((r) => [r.requestId, r.type]), [
    ['old', 'RECEIVE_REPLY_DONE'], ['new', 'RECEIVE_REPLY_DONE'],
  ]);
});

test('侧栏连接前连续问 AI，先选的片段采集较慢时仍按原序投递', async t => {
  const gate = Promise.withResolvers();
  t.mock.method(chrome.tabs, 'sendMessage', () => gate.promise, { times: 1 });
  for (const selection of ['甲', '乙']) {
    chrome.runtime.onMessage.emit({ type: 'ASK_SELECTION', payload: { selection } }, { tab: { windowId: 1, id: 1 } });
  }
  await setImmediate();
  const panel = connect(t);
  await panel.send('GET_SETTINGS');
  assert.equal(panel.replies.length, 1);
  gate.resolve();
  await setImmediate();
  assert.deepEqual(panel.replies.slice(1).map(action => action.payload.selection), ['甲', '乙']);
});

test('设置标签页同步配置，既不占用侧栏也不接收网页操作', async t => {
  const panel = connect(t);
  await panel.send('GET_SETTINGS');
  const options = connect(t, 1, 'options');
  await options.send('GET_SETTINGS');
  await panel.send('SAVE_SETTINGS', 'theme', { theme: 'dark' });
  assert.equal(options.replies.findLast(m => m.type === 'SETTINGS_UPDATED').payload.theme, 'dark');
  chrome.runtime.onMessage.emit({ type: 'ASK_SELECTION', payload: { selection: '片段' } }, { tab: { windowId: 1, id: 1 } });
  await setImmediate();
  assert.equal(panel.replies.at(-1).type, 'ASK_WITH_SELECTION');
  assert.ok(!options.replies.some(m => m.type === 'ASK_WITH_SELECTION'));
  panel.disconnect();
  assert.equal(storage.side_panel_open, undefined);
});

test('侧栏状态按网页所属窗口查询，开关仅通知同窗口网页', async t => {
  const events = [];
  t.mock.method(chrome.tabs, 'sendMessage', async (id, message) => events.push([id, message.open]));
  t.mock.method(chrome.runtime, 'getContexts', async ({ documentIds, windowIds }) => {
    if (documentIds) return [{ windowId: Number(documentIds[0]) }];
    return windowIds.includes(2) ? [{ windowId: 2 }] : [];
  });
  const state = windowId => new Promise(resolve => {
    chrome.runtime.onMessage.emit({ type: 'GET_PANEL_STATE' }, { tab: { windowId } }, resolve);
  });
  assert.deepEqual(await state(1), { open: false });
  assert.deepEqual(await state(2), { open: true });
  const panel = connect(t, 2);
  await panel.send('GET_SETTINGS');
  await setImmediate();
  panel.disconnect();
  await setImmediate();
  assert.deepEqual(events, [[2, true], [2, false]]);
});

test('兼容 Magpie 的两种档位格式，未知与明确无档位的模型分别处理', async t => {
  const panel = connect(t);
  t.mock.method(globalThis, 'fetch', async () => Response.json({ data: [
    { id: 'vendor/a', reasoning_levels: ['low', 'high', 'high'] },
    { id: 'b', supported_reasoning_levels: [{ effort: 'none' }, { effort: 'xhigh' }, null] },
    { id: 'c', reasoning_levels: [] }, { id: 'd' }, { id: 'e', reasoning: false },
  ] }));
  await panel.send('FETCH_MODELS', 'fetch', { baseUrl: 'https://models.test/v1' });
  assert.deepEqual(panel.replies[0].payload, {
    models: ['vendor/a', 'b', 'c', 'd', 'e'],
    reasoningLevels: { 'vendor/a': ['low', 'high'], b: ['none', 'xhigh'], c: [], e: [] },
  });
});

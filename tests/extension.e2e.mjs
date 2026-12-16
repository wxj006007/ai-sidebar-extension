import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { Script } from 'node:vm';
import { chromium } from 'playwright';

const fakePageTitle = '侧栏网页夹具';
const fakePageText = '屋顶花园吸收雨水，为传粉昆虫提供栖息地。';

async function startFixture() {
  const requests = [];
  const image = await readFile('public/icons/icon128.png');
  const server = createServer(async (req, res) => {
    if (req.url === '/') {
      res.setHeader('Content-Type', 'text/html;charset=utf-8');
      res.end('<title>' + fakePageTitle + '</title><main><p>' + fakePageText + '</p><img src="/image.png" width="128" height="128"></main>');
      return;
    }
    if (req.url === '/image.png') {
      res.setHeader('Content-Type', 'image/png');
      res.end(image);
      return;
    }
    let body = '';
    for await (const chunk of req) body += chunk;
    const payload = body ? JSON.parse(body) : undefined;
    const auth = req.headers.authorization;
    requests.push({ path: req.url, auth, payload });
    const expectedKey = req.url.startsWith('/override') ? 'fixture-model' : 'fixture-global';
    if (auth !== 'Bearer ' + expectedKey) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { message: '测试密钥不匹配' } }));
      return;
    }
    if (req.url.endsWith('/models')) {
      res.setHeader('Content-Type', 'application/json');
      const ids = ['fake-model', 'gpt-5.9', 'deepseek-v4-flash-anthropic', 'sub2api-gpt-5.10', 'gpt-image-2'];
      const data = ids.map(id => ({ id }));
      if (req.url.startsWith('/override')) data[0].reasoning_levels = ['none', 'medium'];
      else data[0].supported_reasoning_levels = [{ effort: 'low' }, { effort: 'high' }];
      res.end(JSON.stringify({ data }));
      return;
    }
    const packet = (delta) => 'data: ' + JSON.stringify({ choices: [{ delta }] });
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.write(packet({ reasoning_content: '试验中的思考' }) + '\n\n');
    if (JSON.stringify(payload).includes('请停止这次回复')) return;
    // 无末尾换行，模拟实际网关的一种返回格式。
    res.end(packet({ content: '收到测试请求。' }));
  });
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  return { http: 'http://127.0.0.1:' + server.address().port, requests, server };
}

async function runUntil(fn) {
  const start = Date.now();
  while (Date.now() - start < 6000) {
    if (await fn()) return;
    await new Promise(resolve => setTimeout(resolve, 80));
  }
  assert.fail('等待扩展状态变化超时');
}

test('Chromium 扩展原生流程', { timeout: 90000 }, async t => {
  const dist = resolve('dist');
  const { background } = JSON.parse(await readFile(join(dist, 'manifest.json'), 'utf8'));
  const workerSource = await readFile(join(dist, background.service_worker), 'utf8');
  assert.equal(background.type, undefined, '后台应由浏览器按经典脚本加载');
  assert.doesNotThrow(() => new Script(workerSource), '后台入口应能独立加载');

  const fixture = await startFixture();
  const directory = await mkdtemp(join(tmpdir(), 'ai-sidebar-chromium-'));
  let browser;
  t.after(async () => {
    await browser?.close();
    fixture.server.closeAllConnections();
    await new Promise(resolve => fixture.server.close(resolve));
    await rm(directory, { recursive: true, force: true });
  });
  const launch = () => chromium.launchPersistentContext(directory, {
    channel: 'chromium',
    headless: process.env.SIDEBAR_HEADFUL !== '1',
    args: ['--disable-extensions-except=' + dist, '--load-extension=' + dist, '--enable-unsafe-extension-debugging'],
    viewport: { width: 950, height: 750 },
  });
  browser = await launch();
  browser.setDefaultTimeout(7000);
  const worker = browser.serviceWorkers()[0] ?? await browser.waitForEvent('serviceworker');
  const extensionOrigin = 'chrome-extension://' + new URL(worker.url()).host;
  const panelURL = extensionOrigin + '/src/sidepanel/index.html';
  let panel = await browser.newPage();
  await panel.goto(panelURL);
  await panel.setViewportSize({ width: 420, height: 800 });
  const button = name => panel.getByRole('button', { name, exact: typeof name === 'string' });
  const storage = key => worker.evaluate(key => chrome.storage.local.get(key).then(values => values[key]), key);
  const settings = () => storage('ai_sidebar_settings');
  const textbox = () => panel.getByRole('textbox', { name: '消息', exact: true });
  const send = async prompt => { await textbox().fill(prompt); await button('发送').click(); };

  await t.test('首次添加模型和默认 API Key 一起落盘，关页后仍可用', async () => {
    await button('连接你的 AI 模型，开始对话').click();
    await panel.locator('input[name="baseUrl"]').fill(fixture.http + '/v1');
    await panel.getByLabel('API Key', { exact: true }).fill('fixture-global');
    await button('测试连接').click();
    await panel.getByText('连接成功，发现 5 个模型').waitFor();
    await button('获取模型').click();
    const search = panel.getByRole('searchbox', { name: '搜索模型' });
    const openAi = panel.locator('details').filter({ has: panel.locator('summary').getByText('OpenAI', { exact: true }) });
    await openAi.locator('summary').click();
    assert.deepEqual(await openAi.getByRole('button').allTextContents(), ['sub2api-gpt-5.10添加', 'gpt-5.9添加']);
    await search.fill('DeepSeek flash');
    await panel.getByRole('group', { name: 'DeepSeek', exact: true }).getByRole('button', { name: 'deepseek-v4-flash-anthropic 添加' }).waitFor();
    await search.fill('fake');
    await button('fake-model 添加').click();
    await button('保存设置').click();
    await button(/切换模型.*fake-model/).waitFor();
    assert.equal((await settings()).apiKey, 'fixture-global');
    if (process.env.SIDEBAR_SCREENSHOTS) {
      await button('关闭提示').click();
      await panel.screenshot({ path: join(process.env.SIDEBAR_SCREENSHOTS, 'sidebar-home.png') });
    }
    await panel.close();
    panel = await browser.newPage();
    await panel.goto(panelURL);
    await button(/切换模型.*fake-model/).waitFor();
    await send('检查保存后的请求');
    await panel.getByText('收到测试请求。', { exact: true }).waitFor();
    await button('重新生成').waitFor();
    assert.equal(fixture.requests.at(-1).auth, 'Bearer fixture-global');
    assert.equal(fixture.requests.at(-1).payload.model, 'fake-model');
  });

  await t.test('按网关档位切换思考强度，重开后保留并传给聊天接口', async () => {
    assert.ok(!('reasoning_effort' in fixture.requests.at(-1).payload));
    await panel.setViewportSize({ width: 320, height: 700 });
    await button(/切换模型.*fake-model/).click();
    const effort = panel.getByLabel('思考强度', { exact: true });
    assert.deepEqual(await effort.locator('option').evaluateAll(nodes => nodes.map(n => n.value)), ['', 'low', 'high']);
    await effort.selectOption('high');
    await button(/切换模型.*思考强度高/).waitFor();
    if (process.env.SIDEBAR_SCREENSHOTS) {
      await panel.screenshot({ path: join(process.env.SIDEBAR_SCREENSHOTS, 'effort.png') });
    }
    await panel.reload();
    await button(/切换模型.*思考强度高/).waitFor();
    await send('按高强度回答');
    await panel.getByText('收到测试请求。', { exact: true }).nth(1).waitFor();
    assert.equal(fixture.requests.at(-1).payload.reasoning_effort, 'high');
  });

  await t.test('模型的独立地址和 Key 可单独使用，回复可停止', async () => {
    const opened = browser.waitForEvent('page');
    await button('设置').click();
    const options = await opened;
    await options.waitForURL(extensionOrigin + '/src/options/index.html');
    await options.getByRole('button', { name: '编辑模型 fake-model' }).waitFor();
    if (process.env.SIDEBAR_SCREENSHOTS) {
      await options.screenshot({ path: join(process.env.SIDEBAR_SCREENSHOTS, 'options.png') });
    }
    const edit = options.getByRole('button', { name: '编辑模型 fake-model' });
    await edit.click();
    const setting = options.getByLabel('思考强度', { exact: true });
    assert.equal(await setting.inputValue(), 'high');
    await setting.selectOption('low');
    await options.getByRole('button', { name: '取消', exact: true }).click();
    assert.equal((await settings()).savedModels[0].reasoningEffort, 'high');
    await options.locator('input[name="baseUrl"]').fill('');
    await options.getByLabel('API Key', { exact: true }).fill('');
    await edit.click();
    await options.getByText('为此模型单独设置 API').click();
    await options.locator('input[name="modelUrl"]').fill(fixture.http + '/override/v1');
    await options.locator('.settings-editor').getByLabel('API Key', { exact: true }).fill('fixture-model');
    await options.getByRole('button', { name: '读取档位' }).click();
    await options.getByText('已读取服务支持的档位').waitFor();
    assert.deepEqual(await setting.locator('option').evaluateAll(nodes => nodes.map(n => n.value)), ['', 'none', 'medium']);
    assert.equal(await setting.inputValue(), '');
    await setting.selectOption('none');
    await options.getByRole('button', { name: '保存设置' }).click();
    await options.getByText('设置已保存').waitFor();
    await options.close();
    await send('请停止这次回复');
    await panel.getByText('试验中的思考', { exact: true }).last().waitFor();
    await button('停止生成').click();
    await button('停止生成').waitFor({ state: 'detached' });
    await panel.getByText('已停止生成', { exact: true }).waitFor();
    assert.equal((await settings()).apiKey, '');
    assert.equal(fixture.requests.at(-1).auth, 'Bearer fixture-model');
    assert.equal(fixture.requests.at(-1).payload.reasoning_effort, 'none');
  });

  await t.test('叉号仅本页生效，永久名单按域名保存并可恢复', async () => {
    await panel.close();
    const article = await browser.newPage();
    await article.goto(fixture.http);
    const fab = article.locator('#__ai_sidebar_fab_host__');
    await article.locator('main').evaluate(main => { main.style.height = '200vh'; });
    await fab.waitFor();
    const start = await fab.boundingBox();
    assert.equal(start.width, 32);
    assert.equal(start.height, 32);
    assert.equal(start.x + start.width, await article.evaluate(() => document.documentElement.clientWidth));
    await fab.hover();
    await article.mouse.down();
    await article.mouse.move(start.x + 16, start.y - 84, { steps: 5 });
    await article.mouse.up();
    await runUntil(async () => (await storage('fab_top_ratio')) > 0);
    const box = await fab.boundingBox();
    assert.ok(Math.abs(box.y - start.y + 100) <= 1);
    assert.equal(box.x, start.x);
    if (process.env.SIDEBAR_SCREENSHOTS) {
      await article.screenshot({
        path: join(process.env.SIDEBAR_SCREENSHOTS, 'fab.png'),
        clip: { x: box.x - 128, y: box.y - 64, width: 160, height: 160 }, animations: 'disabled',
      });
    }
    await article.mouse.click(box.x + box.width - 14, box.y - 6);
    await fab.waitFor({ state: 'detached' });
    assert.deepEqual((await settings()).hiddenFabSites, []);
    const second = await browser.newPage();
    await second.goto(fixture.http);
    const secondBox = await second.locator('#__ai_sidebar_fab_host__').boundingBox();
    assert.equal(secondBox.y, box.y);
    assert.equal(await fab.count(), 0);
    await second.close();
    await article.reload();
    await fab.waitFor();

    async function preferences() {
      panel = await browser.newPage();
      await panel.setViewportSize({ width: 320, height: 700 });
      await panel.goto(extensionOrigin + '/src/options/index.html');
      await button('使用偏好').click();
    }
    await preferences();
    await fab.waitFor();
    await panel.getByLabel('网址或域名').fill(fixture.http + '/example');
    await button('添加').click();
    await panel.getByText('127.0.0.1', { exact: true }).waitFor();
    await button('保存设置').click();
    await panel.getByText('设置已保存').waitFor();
    await panel.close();
    await fab.waitFor({ state: 'detached' });
    assert.deepEqual((await settings()).hiddenFabSites, ['127.0.0.1']);
    await article.reload();
    await article.locator('p').evaluate(p => window.getSelection().selectAllChildren(p));
    await article.locator('#__ai_sidebar_bubble_host__').waitFor();
    assert.equal(await fab.count(), 0);
    await preferences();
    await button('恢复显示').click();
    await button('保存设置').click();
    await panel.getByText('设置已保存').waitFor();
    await fab.waitFor();
    await panel.close();
    await article.close();
  });

  await t.test('网页上下文、划词工具栏与悬浮按钮唤起真实侧栏', async () => {
    const article = await browser.newPage();
    await article.goto(fixture.http);
    const fab = article.locator('#__ai_sidebar_fab_host__');
    const toolbar = article.locator('#__ai_sidebar_bubble_host__');
    await fab.waitFor();
    await article.locator('main').evaluate(main => {
      const range = new Range();
      range.selectNodeContents(main);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    });
    await toolbar.waitFor();
    const extensionPage = await browser.newPage();
    await extensionPage.goto(panelURL);
    await article.bringToFront();
    const attachment = await extensionPage.evaluate(() => new Promise(resolve => {
      const port = chrome.runtime.connect({ name: 'sidepanel' });
      port.onMessage.addListener(message => {
        if (message.requestId === 'e2e-page') {
          port.disconnect();
          resolve(message.payload);
        }
      });
      port.postMessage({ type: 'GET_TAB_CONTEXT', requestId: 'e2e-page' });
    }));
    assert.equal(attachment?.text, fakePageText);
    assert.match(attachment?.images?.[0] ?? '', /^data:image\/jpeg;base64,/);
    await extensionPage.close();
    await fab.waitFor();
    const box = await fab.boundingBox();
    await article.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await runUntil(() => worker.evaluate(async () => (await chrome.runtime.getContexts({ contextTypes: ['SIDE_PANEL'] })).length > 0));
    await fab.waitFor({ state: 'detached' });
    const context = await worker.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      const result = await chrome.tabs.sendMessage(tab.id, { type: 'GET_PAGE_CONTEXT' });
      return result?.context;
    });
    assert.equal(context?.title, fakePageTitle);
    assert.equal(context?.text, fakePageText);

    // 用同窗口可操作的侧栏文档检查划词、草稿和实际请求。
    panel = await browser.newPage();
    await panel.goto(panelURL);
    await button('新建对话').click();
    await textbox().fill('比较两条注释');
    await article.bringToFront();
    async function ask(text) {
      await article.locator('p').evaluate((p, text) => {
        const start = p.textContent.indexOf(text);
        window.getSelection().setBaseAndExtent(p.firstChild, start, p.firstChild, start + text.length);
      }, text);
      await toolbar.click({ position: { x: 24, y: 17 } });
      await toolbar.waitFor({ state: 'detached' });
      await panel.locator('.context-chip').getByText(text, { exact: true }).waitFor();
    }
    await ask('屋顶花园');
    await ask('吸收雨水');
    await button('移除注释 1').click();
    assert.deepEqual(await panel.locator('.context-chip p').allTextContents(), ['吸收雨水']);
    await ask('传粉昆虫');
    await button('发送').click();
    await panel.locator('.question-bubble small').nth(1).waitFor();
    await runUntil(() => fixture.requests.at(-1).payload?.messages?.at(-1).content.includes('比较两条注释'));
    const prompt = fixture.requests.at(-1).payload.messages.at(-1).content;
    assert.match(prompt, /【注释 1】.*片段:\n吸收雨水.*【注释 2】.*片段:\n传粉昆虫.*【问题】\n比较两条注释/s);
    assert.equal(await panel.locator('.context-chip').count(), 0);
    await panel.close();
    await worker.evaluate(async () => {
      const key = 'ai_sidebar_settings';
      const values = await chrome.storage.local.get(key);
      await chrome.storage.local.set({ [key]: { ...values[key], showSelectionToolbar: false } });
    });
    await toolbar.waitFor({ state: 'detached' });
  });

  await t.test('工具栏图标由 Chromium 打开真实侧栏', async () => {
    const behavior = await worker.evaluate(() => chrome.sidePanel.getPanelBehavior());
    assert.equal(behavior.openPanelOnActionClick, true);
    const windowId = await worker.evaluate(async () => (await chrome.windows.getCurrent()).id);
    await worker.evaluate(windowId => chrome.sidePanel.close({ windowId }), windowId);
    await runUntil(() => worker.evaluate(async () => !(await chrome.runtime.getContexts({ contextTypes: ['SIDE_PANEL'] })).length));
    const browserSession = await browser.browser().newBrowserCDPSession();
    const { targetId } = await browserSession.send('Target.createTarget', { url: fixture.http, forTab: true });
    await browserSession.send('Extensions.triggerAction', { id: new URL(worker.url()).host, targetId });
    await runUntil(() => worker.evaluate(async () => (await chrome.runtime.getContexts({ contextTypes: ['SIDE_PANEL'] })).length > 0));
  });

  await t.test('侧栏打开时退出浏览器，重启刷新网页可再次唤起侧栏', async () => {
    // 模拟旧版本在退出时未收到侧栏断开事件，留下过期标记。
    await worker.evaluate(() => chrome.storage.local.set({ side_panel_open: true }));
    await browser.close();
    browser = await launch();
    const article = await browser.newPage();
    await article.goto(fixture.http);
    await article.reload();
    const nextWorker = browser.serviceWorkers()[0] ?? await browser.waitForEvent('serviceworker', { timeout: 5000 });
    const openPanels = () => nextWorker.evaluate(async () =>
      (await chrome.runtime.getContexts({ contextTypes: ['SIDE_PANEL'] })).length);
    assert.equal(await openPanels(), 0);
    const fab = article.locator('#__ai_sidebar_fab_host__');
    await fab.waitFor({ timeout: 2500 });
    await fab.click();
    await runUntil(async () => await openPanels() > 0);
    await fab.waitFor({ state: 'detached', timeout: 3000 });
    await article.reload();
    await runUntil(() => nextWorker.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      return chrome.tabs.sendMessage(tab.id, { type: 'GET_PAGE_CONTEXT' }).then(r => r?.ok).catch(() => false);
    }));
    assert.equal(await fab.count(), 0);
    await nextWorker.evaluate(async () => {
      const { id } = await chrome.windows.getCurrent();
      await chrome.sidePanel.close({ windowId: id });
    });
    await fab.waitFor({ timeout: 3000 });
  });
});

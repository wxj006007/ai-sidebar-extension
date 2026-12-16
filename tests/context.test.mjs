import assert from 'node:assert/strict';
import test from 'node:test';

import { compose, emptyDraft, splitPrompt } from '../src/sidepanel/context/compose.ts';
import { chatReducer, initialState } from '../src/sidepanel/context/chat-state.ts';
import {
  CONTEXT_WINDOW_RADIUS,
  buildUserContent,
  normalizeWhitespace,
} from '../src/shared/context-format.ts';

const baseContext = {
  title: '页面标题',
  url: 'https://example.com/page',
};

test('attachFullPage 无视 pageContextMode，始终附完整正文并保留选区', () => {
  const text =
    '前'.repeat(CONTEXT_WINDOW_RADIUS + 100) +
    '目标片段' +
    '后'.repeat(CONTEXT_WINDOW_RADIUS + 100);

  for (const mode of ['selection', 'window', 'full']) {
    const result = buildUserContent(
      '请解释这段话',
      { ...baseContext, selection: '目标片段', text, attachFullPage: true },
      mode
    );

    assert.ok(result.includes('用户在页面中选中的片段:\n目标片段'), mode);
    assert.ok(
      result.includes(`页面正文（仅供理解背景，选中片段出自其中）:\n${text}`),
      mode
    );
    assert.ok(!result.includes('选中片段的上下文'), mode);
  }
});

test('window 模式只发选区前后窗口，不携带窗口外正文', () => {
  const text =
    '前'.repeat(CONTEXT_WINDOW_RADIUS + 50) +
    '目标片段' +
    '后'.repeat(CONTEXT_WINDOW_RADIUS + 50);

  const result = buildUserContent(
    '这段是什么意思？',
    { ...baseContext, selection: '目标片段', text },
    'window'
  );

  assert.ok(
    result.includes(
      '选中片段的上下文（仅供理解背景）:\n' +
        `…${'前'.repeat(CONTEXT_WINDOW_RADIUS)}目标片段${'后'.repeat(CONTEXT_WINDOW_RADIUS)}…`
    )
  );
  assert.ok(!result.includes('页面正文'));
});

test('window 定位不到选区或正文为空时退化为仅发送选中片段', () => {
  const notFound = buildUserContent(
    '解释一下',
    { ...baseContext, selection: '选中句子', text: '正文中找不到这段文字' },
    'window'
  );
  assert.ok(notFound.includes('用户在页面中选中的片段:\n选中句子'));
  assert.ok(!notFound.includes('选中片段的上下文'));
  assert.ok(!notFound.includes('正文中找不到这段文字'));

  const emptyBody = buildUserContent(
    '解释一下',
    { ...baseContext, selection: '选中句子', text: '' },
    'window'
  );
  assert.ok(emptyBody.includes('用户在页面中选中的片段:\n选中句子'));
  assert.ok(!emptyBody.includes('页面正文'));
});

test('未附加全文时，full 附完整正文，selection 仅附选中片段', () => {
  const text = '页首内容\n\n目标片段\n\n页尾内容';
  const context = { ...baseContext, selection: '目标片段', text };

  const full = buildUserContent('问题', context, 'full');
  assert.ok(full.includes(`页面正文（仅供理解背景，选中片段出自其中）:\n${text}`));

  const selectionOnly = buildUserContent('问题', context, 'selection');
  assert.ok(selectionOnly.includes('用户在页面中选中的片段:\n目标片段'));
  assert.ok(!selectionOnly.includes('页首内容'));
  assert.ok(!selectionOnly.includes('页尾内容'));
  assert.ok(!selectionOnly.includes('页面正文'));
});

test('无选区时仅 attachFullPage 附加正文，否则只发送标题和 URL', () => {
  const context = { ...baseContext, selection: '', text: '完整页面正文' };

  const attached = buildUserContent('问题', { ...context, attachFullPage: true }, 'selection');
  assert.ok(attached.includes('页面正文:\n完整页面正文'));
  assert.ok(!attached.includes('用户在页面中选中的片段'));

  const blankRightClick = buildUserContent('问题', context, 'full');
  assert.ok(blankRightClick.includes('标题: 页面标题'));
  assert.ok(blankRightClick.includes('URL: https://example.com/page'));
  assert.ok(blankRightClick.includes('【问题】\n问题'));
  assert.ok(!blankRightClick.includes('完整页面正文'));
});

test('空白归一化保持选区可定位，纯空白上下文不注入正文模板', () => {
  assert.equal(
    normalizeWhitespace('  第一段\t 内容\u00a0。\n\n\n第二段  '),
    '第一段 内容 。\n\n第二段'
  );
  assert.equal(normalizeWhitespace(' \t\n\u00a0 '), '');

  const selection = normalizeWhitespace('目标\t片段');
  const pageText = normalizeWhitespace('  前文\n\n\n目标\t片段\n\n后文  ');
  assert.equal(selection, '目标 片段');

  const result = buildUserContent(
    '解释一下',
    { ...baseContext, selection, text: pageText },
    'window'
  );
  assert.ok(result.includes('选中片段的上下文（仅供理解背景）:\n前文\n\n目标 片段\n\n后文'));

  const noPageContext = { selection: '', title: '', url: '', text: '不应发送的正文' };
  assert.equal(buildUserContent('仅问题', noPageContext, 'window'), '仅问题');
});

test('连续问 AI 保留草稿，多段注释按顺序发送，编辑只替换问题', () => {
  let state = initialState({ conversations: [] });
  const conversationId = state.currentConversationId;
  state = chatReducer(state, { type: 'DRAFT', conversationId, patch: { text: '比较差异' } });
  for (const selection of ['第一段', '第二段']) {
    const page = { ...baseContext, selection, text: '背景 第一段 第二段', images: [selection] };
    state = chatReducer(state, { type: 'ATTACH_PAGE', conversationId, page });
  }
  const draft = state.drafts[conversationId];
  const message = compose(draft, 'full');
  assert.deepEqual(message.images, ['第一段', '第二段']);
  assert.equal(message.content.match(/背景 第一段 第二段/g).length, 1);
  assert.match(message.content, /注释 1.*第一段.*注释 2.*第二段.*【问题】/s);
  assert.equal(splitPrompt(message).question, '比较差异');
  assert.doesNotMatch(compose(draft, 'selection').content, /背景/);
  assert.deepEqual(emptyDraft.contexts, []);
});

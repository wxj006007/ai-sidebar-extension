import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chatReducer, initialState } from '../src/sidepanel/context/chat-state.ts';
import { historyFor } from '../src/sidepanel/context/compose.ts';

const conversation = id => ({ id, title: '新对话', messages: [], createdAt: 1, updatedAt: 1 });
const setup = () => initialState({ conversations: [conversation('a'), conversation('b')], currentConversationId: 'a' });
const question = { id: 'user', role: 'user', content: '问题', timestamp: 2 };
const begin = state => chatReducer(state, {
  type: 'SEND', conversationId: 'a', messages: [question], clearDraft: true,
  reply: { id: 'request', role: 'assistant', content: '', timestamp: 3, isStreaming: true },
});

test('切换会话后仍向发起会话写入回复，过期回执无效', () => {
  const selected = chatReducer(begin(setup()), { type: 'SWITCH_CONVERSATION', conversationId: 'b' });
  const oldReply = { type: 'REPLY', requestId: 'previous', patch: { content: '旧回复' }, done: true };
  assert.equal(chatReducer(selected, oldReply), selected);
  const done = chatReducer(selected, { ...oldReply, requestId: 'request', patch: { content: '正确回复' } });
  assert.equal(done.currentConversationId, 'b');
  assert.equal(done.conversations[0].messages[1].content, '正确回复');
  assert.deepEqual(done.conversations[1].messages, []);
});

test('首字前停止可见，生成状态不会作为助手回复发给 API', () => {
  const stopped = chatReducer(begin(setup()), { type: 'STOP' });
  const done = chatReducer(stopped, { type: 'REPLY', requestId: 'request', patch: { content: '' }, done: true });
  assert.equal(done.conversations[0].messages[1].stopped, true);
  assert.deepEqual(historyFor(done.conversations[0].messages).map(entry => entry.role), ['user']);
});

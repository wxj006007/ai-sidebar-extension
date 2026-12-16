import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groupModels, groupSavedModels } from '../src/sidepanel/modelGroups.ts';

test('中转前缀和协议后缀不改变厂商，专用模型和未知项各有去处', () => {
  const ids = ['proxy/DeepSeek-v4-anthropic', 'gpt-image-2', 'sub2api-gpt-5.4', 'custom', 'qwen3-rerank'];
  const groups = groupModels(ids.map(id => ({ id })));
  assert.deepEqual(groups.map(group => [group.label, ...group.models.map(m => m.id)]), [
    ['OpenAI', 'sub2api-gpt-5.4'],
    ['DeepSeek', 'proxy/DeepSeek-v4-anthropic'],
    ['图像生成', 'gpt-image-2'],
    ['向量与重排', 'qwen3-rerank'],
    ['其他', 'custom'],
  ]);
});

test('按数字比较版本，通用名在快照之前，日期由新到旧', () => {
  const ids = ['gpt-5.9', 'gpt-5.10-preview', 'gpt-5.10-2025-01-01', 'gpt-5.10', 'gpt-5.10-2025-02-01'];
  const [openai] = groupModels(ids.map(id => ({ id })));
  assert.deepEqual(openai.models.map(model => model.id), [
    'gpt-5.10', 'gpt-5.10-2025-02-01', 'gpt-5.10-2025-01-01', 'gpt-5.10-preview', 'gpt-5.9',
  ]);
});

test('搜索支持厂商、别名和版本，保留同 ID 的不同收藏及原顺序', () => {
  const one = { uid: 'one', id: 'claude-opus-4-6', alias: '写作' };
  const two = { uid: 'two', id: one.id, alias: '代码' };
  const models = [{ uid: 'first', id: 'gpt-4o' }, one, two];
  assert.deepEqual(groupSavedModels(models), [{ label: '', models }]);
  assert.deepEqual(groupModels(models, 'AnThRoPiC 4.6')[0].models, [one, two]);
  assert.deepEqual(groupModels(models, '代码')[0].models, [two]);
  assert.deepEqual(groupModels(models, 'no-such-model'), []);
  assert.equal(models[0].uid, 'first');
});

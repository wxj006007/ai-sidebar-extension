import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_SETTINGS } from '../src/shared/constants.ts';
import { applySettingsPatch, isReady, normalizeSettings, resolveModelConfig } from '../src/shared/settings.ts';

test('旧模型名、纯字符串列表与页面模式迁移后可跨读取定位', () => {
  assert.deepEqual(normalizeSettings(null), DEFAULT_SETTINGS);
  const raw = { savedModels: ['a', { id: 'b' }], model: 'c', includePageText: true };
  const first = normalizeSettings(raw);
  assert.deepEqual(first, normalizeSettings(raw));
  assert.deepEqual(first, normalizeSettings(first));
  assert.deepEqual(first.savedModels.map((m) => m.id), ['a', 'b', 'c']);
  assert.equal(first.model, first.savedModels[2].uid);
  assert.equal(first.pageContextMode, 'full');
  assert.equal(normalizeSettings({ pageContextMode: 'page' }).pageContextMode, 'full');
  assert.equal(normalizeSettings({ ...raw, pageContextMode: 'selection' }).pageContextMode, 'selection');
});

test('同名模型以 uid 区分网关，按字段继承全局配置，模型独立配置也可就绪', () => {
  const raw = {
    model: 'a',
    savedModels: ['a', { id: 'a', baseUrl: ' https://other.test/v1 ', apiKey: ' model-key ' }],
  };
  const initial = normalizeSettings(raw);
  const [first, second] = initial.savedModels;
  assert.equal(initial.model, first.uid);
  assert.notEqual(first.uid, second.uid);
  assert.equal(isReady(initial), false);

  const selected = normalizeSettings({ ...raw, model: second.uid });
  assert.equal(isReady(selected), true);
  assert.deepEqual(resolveModelConfig(selected), {
    baseUrl: 'https://other.test/v1', apiKey: 'model-key', modelId: 'a',
  });
  const inherited = normalizeSettings({
    model: first.uid, savedModels: [{ ...first, apiKey: 'my-key' }],
    baseUrl: 'https://global.test/v1', apiKey: 'global-key',
  });
  assert.deepEqual(resolveModelConfig(inherited), {
    baseUrl: 'https://global.test/v1', apiKey: 'my-key', modelId: 'a',
  });
  assert.equal(isReady({ ...inherited, baseUrl: 'invalid' }), false);
});

test('清理误加入的内部 uid，已删除的模型不会重新出现', () => {
  const uid = '90f828cb-acab-41b8-8ba3-c9364d4a5917';
  const settings = normalizeSettings({ model: uid, savedModels: [{ uid, id: 'a' }, uid] });
  assert.deepEqual(settings.savedModels, [{ uid, id: 'a' }]);
  assert.equal(normalizeSettings({ ...settings, savedModels: [] }).model, '');
});

test('旧隐藏域名和新粘贴的网址按 hostname 去重，排除非网页地址', () => {
  const hiddenFabSites = ['old.test', 'https://OLD.test:8080/page', 'blog.old.test', 'file:///a', '*.test', 'bad host'];
  const settings = normalizeSettings({ hiddenFabSites });
  assert.deepEqual(settings.hiddenFabSites, ['old.test', 'blog.old.test']);
  assert.deepEqual(normalizeSettings(settings), settings);
});

test('思考强度跟随模型 uid，切回默认移除参数，拒绝无效档位', () => {
  const initial = normalizeSettings({ model: 'a', savedModels: [
    { uid: 'a', id: 'same', reasoningLevels: ['low', 'high'] },
    { uid: 'b', id: 'same', reasoningLevels: [], reasoningEffort: 'high' },
  ] });
  const high = applySettingsPatch(initial, { modelEffort: { uid: 'a', effort: 'high' } });
  assert.equal(resolveModelConfig(high).reasoningEffort, 'high');
  assert.equal(resolveModelConfig({ ...high, model: 'b' }).reasoningEffort, undefined);
  assert.throws(() => applySettingsPatch(high, { modelEffort: { uid: 'a', effort: 'max' } }));
  const reset = applySettingsPatch(high, { modelEffort: { uid: 'a', effort: '' } });
  assert.deepEqual(reset, initial);
});

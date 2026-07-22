import React, { useState, useEffect, useRef } from 'react';
import { useChat } from '../context/ChatContext';
import { Settings } from '../../shared/types';

interface Props {
  onClose: () => void;
}

export default function SettingsPanel({ onClose }: Props) {
  const { state, saveSettings, fetchModels, testConnection } = useChat();
  const [form, setForm] = useState<Settings>(state.settings);
  // 拉取到的临时列表（未收藏），点 + 加入 savedModels
  const [fetchedModels, setFetchedModels] = useState<string[]>([]);
  const [fetching, setFetching] = useState(false);
  const [testing, setTesting] = useState(false);
  const [manualInput, setManualInput] = useState('');
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [saved, setSaved] = useState(false);
  // 标记本地是否有未保存改动，避免 background 下发的 SETTINGS_UPDATED 覆盖正在编辑的表单
  const dirtyRef = useRef(false);

  // 当 background 下发 settings 后同步到表单（仅在没有本地未保存改动时）
  useEffect(() => {
    if (!dirtyRef.current) {
      setForm(state.settings);
    }
  }, [state.settings]);

  const markDirty = () => {
    dirtyRef.current = true;
    setSaved(false);
    setMsg(null);
  };

  const update = <K extends keyof Settings>(key: K, value: Settings[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    markDirty();
  };

  const addModel = (name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    if (form.savedModels.includes(trimmed)) {
      setMsg({ type: 'err', text: `模型 ${trimmed} 已在列表中` });
      return;
    }
    setForm((prev) => ({
      ...prev,
      savedModels: [...prev.savedModels, trimmed],
      // 如果当前没有激活模型，自动激活刚加入的
      model: prev.model || trimmed,
    }));
    markDirty();
  };

  const removeModel = (name: string) => {
    setForm((prev) => {
      const next = prev.savedModels.filter((m) => m !== name);
      let model = prev.model;
      if (model === name) {
        model = next[0] || '';
      }
      return { ...prev, savedModels: next, model };
    });
    markDirty();
  };

  const activateModel = (name: string) => {
    setForm((prev) => ({ ...prev, model: name }));
    markDirty();
  };

  const handleFetchModels = async () => {
    if (!form.baseUrl.trim()) {
      setMsg({ type: 'err', text: '请先填写 base_url' });
      return;
    }
    setFetching(true);
    setMsg(null);
    const result = await fetchModels(form.baseUrl.trim(), form.apiKey.trim());
    setFetching(false);
    if (result.error) {
      setMsg({ type: 'err', text: `拉取失败: ${result.error}` });
    } else if (result.models && result.models.length > 0) {
      setFetchedModels(result.models);
      setMsg({ type: 'ok', text: `拉取到 ${result.models.length} 个模型，点 + 收藏` });
    } else {
      setMsg({ type: 'err', text: '后端未返回模型列表，可手动添加' });
    }
  };

  const handleTestConnection = async () => {
    if (!form.baseUrl.trim()) {
      setMsg({ type: 'err', text: '请先填写 base_url' });
      return;
    }
    setTesting(true);
    setMsg(null);
    const result = await testConnection(form.baseUrl.trim(), form.apiKey.trim());
    setTesting(false);
    if (result.error) {
      setMsg({ type: 'err', text: `连接失败: ${result.error}` });
    } else if (result.models && result.models.length > 0) {
      setFetchedModels(result.models);
      setMsg({ type: 'ok', text: `连接正常，可用 ${result.models.length} 个模型` });
    } else {
      setMsg({ type: 'ok', text: '连接正常' });
    }
  };

  const handleManualAdd = () => {
    if (!manualInput.trim()) return;
    addModel(manualInput);
    setManualInput('');
  };

  const handleSave = () => {
    saveSettings(form);
    dirtyRef.current = false;
    setSaved(true);
    setMsg({ type: 'ok', text: '已保存' });
  };

  // 恢复某站点悬浮窗显示：立即生效（独立于表单 dirty 流程）
  const restoreSite = (site: string) => {
    const next: Settings = {
      ...state.settings,
      hiddenFabSites: state.settings.hiddenFabSites.filter((s) => s !== site),
    };
    saveSettings(next);
    // 同步到本地表单，避免未保存的表单回写覆盖
    setForm((prev) => ({ ...prev, hiddenFabSites: next.hiddenFabSites }));
    setMsg({ type: 'ok', text: `已恢复 ${site} 的悬浮窗` });
  };

  return (
    <div className="flex-1 overflow-y-auto px-4 py-4 bg-gray-50">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-base font-semibold text-gray-800">设置</h2>
        <button
          onClick={onClose}
          className="p-1.5 text-gray-500 hover:text-primary-600 hover:bg-primary-50 rounded-lg transition-colors"
          title="返回对话"
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </div>

      <div className="space-y-4">
        {/* Base URL */}
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">Base URL</label>
          <input
            type="text"
            value={form.baseUrl}
            onChange={(e) => update('baseUrl', e.target.value)}
            placeholder="https://api.example.com/v1"
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-transparent"
          />
          <p className="text-[10px] text-gray-400 mt-1">OpenAI 兼容接口地址，通常以 /v1 结尾</p>
        </div>

        {/* API Key */}
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">API Key</label>
          <input
            type="password"
            value={form.apiKey}
            onChange={(e) => update('apiKey', e.target.value)}
            placeholder="sk-..."
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-transparent"
          />
        </div>

        {/* 测试连接 */}
        <button
          onClick={handleTestConnection}
          disabled={testing || !form.baseUrl.trim()}
          className="w-full rounded-lg border border-primary-300 bg-primary-50 hover:bg-primary-100 disabled:opacity-50 disabled:cursor-not-allowed px-4 py-2 text-sm font-medium text-primary-700 transition-colors"
        >
          {testing ? '测试中...' : '测试连接'}
        </button>

        {/* 模型管理区 */}
        <div className="pt-2 border-t border-gray-200">
          <div className="flex items-center justify-between mb-2">
            <label className="block text-xs font-medium text-gray-600">模型管理</label>
            <button
              onClick={handleFetchModels}
              disabled={fetching || !form.baseUrl.trim()}
              className="text-[11px] text-primary-600 hover:text-primary-700 disabled:text-gray-400"
            >
              {fetching ? '拉取中...' : '从 API 拉取模型'}
            </button>
          </div>

          {/* 临时拉取的列表（点 + 收藏） */}
          {fetchedModels.length > 0 && (
            <div className="mb-3 rounded-lg border border-gray-200 bg-white max-h-40 overflow-y-auto">
              {fetchedModels.map((m) => {
                const saved = form.savedModels.includes(m);
                return (
                  <div
                    key={m}
                    className="flex items-center justify-between px-3 py-1.5 border-b border-gray-100 last:border-b-0"
                  >
                    <span className="text-xs text-gray-700 truncate flex-1 mr-2" title={m}>{m}</span>
                    <button
                      onClick={() => addModel(m)}
                      disabled={saved}
                      className={`shrink-0 text-[11px] px-2 py-0.5 rounded transition-colors ${
                        saved
                          ? 'text-gray-400 cursor-not-allowed'
                          : 'text-primary-600 hover:bg-primary-50'
                      }`}
                    >
                      {saved ? '已收藏' : '+ 收藏'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {/* 手动添加 */}
          <div className="flex items-center gap-2 mb-3">
            <input
              type="text"
              value={manualInput}
              onChange={(e) => setManualInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleManualAdd();
                }
              }}
              placeholder="手动输入模型名，如 gpt-4o"
              className="flex-1 rounded-lg border border-gray-300 px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-transparent"
            />
            <button
              onClick={handleManualAdd}
              disabled={!manualInput.trim()}
              className="shrink-0 rounded-lg bg-primary-600 hover:bg-primary-700 disabled:bg-gray-300 text-white px-3 py-1.5 text-xs font-medium transition-colors"
            >
              添加
            </button>
          </div>

          {/* 已收藏模型列表 */}
          <div className="rounded-lg border border-gray-200 bg-white min-h-[40px]">
            {form.savedModels.length === 0 ? (
              <p className="text-[11px] text-gray-400 px-3 py-3 text-center">
                尚未收藏任何模型，拉取或手动添加后在此显示
              </p>
            ) : (
              form.savedModels.map((m) => {
                const active = form.model === m;
                return (
                  <div
                    key={m}
                    className={`flex items-center justify-between px-3 py-2 border-b border-gray-100 last:border-b-0 ${
                      active ? 'bg-primary-50' : ''
                    }`}
                  >
                    <button
                      onClick={() => activateModel(m)}
                      className="flex items-center gap-2 flex-1 min-w-0 text-left"
                      title="点击设为激活模型"
                    >
                      <span
                        className={`w-3 h-3 rounded-full shrink-0 border ${
                          active
                            ? 'bg-primary-600 border-primary-600'
                            : 'border-gray-300'
                        }`}
                      />
                      <span
                        className={`text-xs truncate ${
                          active ? 'text-primary-700 font-medium' : 'text-gray-700'
                        }`}
                        title={m}
                      >
                        {m}
                      </span>
                      {active && (
                        <span className="text-[10px] text-primary-600 shrink-0">激活中</span>
                      )}
                    </button>
                    <button
                      onClick={() => removeModel(m)}
                      className="shrink-0 p-1 text-gray-400 hover:text-red-500 transition-colors"
                      title="删除"
                    >
                      <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6M1 7h22M9 7V4a1 1 0 011-1h4a1 1 0 011 1v3"
                        />
                      </svg>
                    </button>
                  </div>
                );
              })
            )}
          </div>
          <p className="text-[10px] text-gray-400 mt-1">
            点击模型设为激活；右侧垃圾桶删除。激活模型用于下一次对话。
          </p>
        </div>

        {/* includePageText */}
        <label className="flex items-start gap-2 cursor-pointer pt-2 border-t border-gray-200">
          <input
            type="checkbox"
            checked={form.includePageText}
            onChange={(e) => update('includePageText', e.target.checked)}
            className="mt-0.5 rounded border-gray-300 text-primary-600 focus:ring-primary-500"
          />
          <div>
            <span className="text-xs font-medium text-gray-700">附带页面正文摘要</span>
            <p className="text-[10px] text-gray-400">
              右键问 AI 时，把页面正文前 2000 字一并发给模型（消耗更多 token）
            </p>
          </div>
        </label>

        {/* 悬浮窗管理 */}
        <div className="pt-2 border-t border-gray-200">
          <label className="block text-xs font-medium text-gray-600 mb-1">悬浮窗</label>
          <p className="text-[10px] text-gray-400 mb-2">
            点击页面悬浮图标左下角的小叉叉，可让该页面不再显示悬浮窗。
          </p>
          <div className="rounded-lg border border-gray-200 bg-white min-h-[40px]">
            {state.settings.hiddenFabSites.length === 0 ? (
              <p className="text-[11px] text-gray-400 px-3 py-3 text-center">
                所有页面都会显示悬浮窗
              </p>
            ) : (
              state.settings.hiddenFabSites.map((site) => (
                <div
                  key={site}
                  className="flex items-center justify-between px-3 py-2 border-b border-gray-100 last:border-b-0"
                >
                  <span className="text-xs text-gray-700 truncate flex-1 mr-2" title={site}>
                    {site}
                  </span>
                  <button
                    onClick={() => restoreSite(site)}
                    className="shrink-0 text-[11px] px-2 py-0.5 rounded text-primary-600 hover:bg-primary-50 transition-colors"
                  >
                    恢复显示
                  </button>
                </div>
              ))
            )}
          </div>
        </div>

        {msg && (
          <p className={`text-xs ${msg.type === 'ok' ? 'text-green-600' : 'text-red-600'}`}>
            {msg.text}
          </p>
        )}

        <button
          onClick={handleSave}
          className={`w-full rounded-lg px-4 py-2.5 text-sm font-medium transition-colors ${
            saved
              ? 'bg-green-500 text-white'
              : 'bg-primary-600 hover:bg-primary-700 text-white'
          }`}
        >
          {saved ? '已保存' : '保存设置'}
        </button>
      </div>
    </div>
  );
}

import React, { useState, useEffect, useRef } from 'react';
import { useChat } from '../context/ChatContext';
import { Settings, SavedModel } from '../../shared/types';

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
  // 正在行内编辑的模型 id 及其草稿
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<{ alias: string; apiKey: string; baseUrl: string }>({
    alias: '',
    apiKey: '',
    baseUrl: '',
  });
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
    if (form.savedModels.some((m) => m.id === trimmed)) {
      setMsg({ type: 'err', text: `模型 ${trimmed} 已在列表中` });
      return;
    }
    setForm((prev) => ({
      ...prev,
      savedModels: [...prev.savedModels, { id: trimmed }],
      // 如果当前没有激活模型，自动激活刚加入的
      model: prev.model || trimmed,
    }));
    markDirty();
  };

  const removeModel = (id: string) => {
    if (editingId === id) setEditingId(null);
    setForm((prev) => {
      const next = prev.savedModels.filter((m) => m.id !== id);
      let model = prev.model;
      if (model === id) {
        model = next[0]?.id || '';
      }
      return { ...prev, savedModels: next, model };
    });
    markDirty();
  };

  const activateModel = (id: string) => {
    setForm((prev) => ({ ...prev, model: id }));
    markDirty();
  };

  const startEdit = (m: SavedModel) => {
    setEditingId(m.id);
    setEditDraft({ alias: m.alias || '', apiKey: m.apiKey || '', baseUrl: m.baseUrl || '' });
  };

  const saveEdit = () => {
    if (!editingId) return;
    const alias = editDraft.alias.trim();
    const apiKey = editDraft.apiKey.trim();
    const baseUrl = editDraft.baseUrl.trim();
    setForm((prev) => ({
      ...prev,
      savedModels: prev.savedModels.map((m) =>
        m.id === editingId
          ? { ...m, alias: alias || undefined, apiKey: apiKey || undefined, baseUrl: baseUrl || undefined }
          : m
      ),
    }));
    setEditingId(null);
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
      setMsg({ type: 'err', text: `拉取失败：${result.error}` });
    } else if (result.models && result.models.length > 0) {
      setFetchedModels(result.models);
      setMsg({ type: 'ok', text: `拉取到 ${result.models.length} 个模型，点 + 收藏` });
    } else {
      setMsg({ type: 'err', text: '后端未返回模型列表，可手动添加' });
    }
  };

  const handleTestConnection = async () => {
    // 测试连接时使用当前激活模型的配置
    const activeModel = form.savedModels.find(m => m.id === form.model);
    const baseUrl = activeModel?.baseUrl || form.baseUrl;
    const apiKey = activeModel?.apiKey || form.apiKey;

    if (!baseUrl.trim()) {
      setMsg({ type: 'err', text: '请先为当前激活模型配置 base_url' });
      return;
    }
    setTesting(true);
    setMsg(null);
    const result = await testConnection(baseUrl.trim(), apiKey.trim());
    setTesting(false);
    if (result.error) {
      setMsg({ type: 'err', text: `连接失败：${result.error}` });
    } else if (result.modelCount !== undefined) {
      setMsg({ type: 'ok', text: `连接正常（检测到 ${result.modelCount} 个模型）` });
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

  // 获取当前激活模型的完整配置
  const activeModel = form.model ? form.savedModels.find(m => m.id === form.model) : null;
  const activeBaseUrl = activeModel?.baseUrl || '';
  const activeApiKey = activeModel?.apiKey || '';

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
        {/* 当前激活模型信息 */}
        {form.model ? (
          <div className={`rounded-lg border p-3 ${activeModel ? 'bg-green-50 border-green-200' : 'bg-yellow-50 border-yellow-200'}`}>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-medium text-gray-700">
                当前激活模型：<span className="font-bold">{form.model}</span>
              </span>
              {activeModel && (
                <span className="text-[10px] bg-green-200 text-green-700 px-2 py-0.5 rounded-full">
                  已配置
                </span>
              )}
            </div>
            <div className="text-[10px] text-gray-600 space-y-1">
              <div className="flex items-center gap-2">
                <span className="min-w-[40px] text-gray-500">Base URL:</span>
                <code className="text-xs bg-white px-2 py-0.5 rounded border flex-1 truncate">
                  {activeBaseUrl || <span className="text-gray-400 italic">未配置（使用全局默认）</span>}
                </code>
              </div>
              <div className="flex items-center gap-2">
                <span className="min-w-[40px] text-gray-500">API Key:</span>
                <span className="text-xs bg-white px-2 py-0.5 rounded border flex-1">
                  {activeApiKey
                    ? `${activeApiKey.substring(0, 4)}...${activeApiKey.substring(activeApiKey.length - 4)}`
                    : <span className="text-gray-400 italic">未配置（使用全局默认）</span>
                  }
                </span>
              </div>
            </div>
          </div>
        ) : (
          <div className="rounded-lg border border-yellow-200 bg-yellow-50 p-3">
            <p className="text-xs text-yellow-700">尚未选择激活模型，请在下方选择一个模型</p>
          </div>
        )}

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
                const saved = form.savedModels.some((x) => x.id === m);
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
                const active = form.model === m.id;
                const editing = editingId === m.id;
                return (
                  <div key={m.id} className="border-b border-gray-100 last:border-b-0">
                    <div
                      className={`flex items-center justify-between px-3 py-2 ${
                        active ? 'bg-primary-50' : ''
                      }`}
                    >
                      <button
                        onClick={() => activateModel(m.id)}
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
                        <span className="min-w-0 flex-1">
                          <span
                            className={`block text-xs truncate ${
                              active ? 'text-primary-700 font-medium' : 'text-gray-700'
                            }`}
                            title={m.alias || m.id}
                          >
                            {m.alias || m.id}
                          </span>
                          {m.alias && (
                            <span className="block text-[10px] text-gray-400 truncate" title={m.id}>
                              {m.id}
                            </span>
                          )}
                        </span>
                        {m.apiKey && (
                          <span
                            className="shrink-0 text-[9px] px-1 py-0.5 rounded bg-violet-50 text-violet-600 border border-violet-100"
                            title="该模型使用独立 API Key"
                          >
                            独立 Key
                          </span>
                        )}
                        {m.baseUrl && (
                          <span
                            className="shrink-0 text-[9px] px-1 py-0.5 rounded bg-blue-50 text-blue-600 border border-blue-100 ml-1"
                            title="该模型使用独立的 Base URL"
                          >
                            独立 URL
                          </span>
                        )}
                        {active && (
                          <span className="text-[10px] text-primary-600 shrink-0">激活中</span>
                        )}
                      </button>
                      <div className="flex items-center shrink-0">
                        <button
                          onClick={() => (editing ? setEditingId(null) : startEdit(m))}
                          className={`p-1 transition-colors ${
                            editing ? 'text-primary-600' : 'text-gray-400 hover:text-primary-600'
                          }`}
                          title={editing ? '收起编辑' : '编辑模型'}
                        >
                          <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              strokeWidth={2}
                              d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"
                            />
                          </svg>
                        </button>
                        <button
                          onClick={() => removeModel(m.id)}
                          className="p-1 text-gray-400 hover:text-red-500 transition-colors"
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
                    </div>

                    {/* 行内编辑：别名 + 独立 API Key + 独立 Base URL */}
                    {editing && (
                      <div className="px-3 pb-3 pt-1 bg-gray-50 border-t border-gray-100">
                        <label className="block text-[10px] font-medium text-gray-500 mb-1">别名</label>
                        <input
                          type="text"
                          value={editDraft.alias}
                          onChange={(e) => setEditDraft((d) => ({ ...d, alias: e.target.value }))}
                          placeholder={m.id}
                          className="w-full rounded-lg border border-gray-300 px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-transparent mb-2"
                        />
                        <label className="block text-[10px] font-medium text-gray-500 mb-1">
                          独立 Base URL
                        </label>
                        <input
                          type="text"
                          value={editDraft.baseUrl}
                          onChange={(e) => setEditDraft((d) => ({ ...d, baseUrl: e.target.value }))}
                          placeholder="https://api.example.com/v1"
                          className="w-full rounded-lg border border-gray-300 px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-transparent mb-2"
                        />
                        <label className="block text-[10px] font-medium text-gray-500 mb-1">
                          独立 API Key
                        </label>
                        <input
                          type="password"
                          value={editDraft.apiKey}
                          onChange={(e) => setEditDraft((d) => ({ ...d, apiKey: e.target.value }))}
                          placeholder="sk-..."
                          className="w-full rounded-lg border border-gray-300 px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-transparent"
                        />
                        <div className="flex justify-end gap-2 mt-2">
                          <button
                            onClick={() => setEditingId(null)}
                            className="px-2.5 py-1 text-[11px] text-gray-500 hover:text-gray-700 transition-colors"
                          >
                            取消
                          </button>
                          <button
                            onClick={saveEdit}
                            className="px-2.5 py-1 text-[11px] font-medium rounded-md bg-primary-600 hover:bg-primary-700 text-white transition-colors"
                          >
                            确定
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
          <p className="text-[10px] text-gray-400 mt-1">
            点击模型设为激活；铅笔图标编辑模型的别名、Base URL 与 API Key。修改后需点底部「保存设置」生效。
          </p>
        </div>

        {/* 页面上下文 */}
        <div className="pt-2 border-t border-gray-200">
          <label className="block text-xs font-medium text-gray-600 mb-1">选中文字问 AI 时的上下文</label>
          <p className="text-[10px] text-gray-400 mb-2">
            选中片段往往是「它」「这段话」这类指代，需要周围文字才能准确理解
          </p>
          <div className="space-y-2">
            <label className="flex items-start gap-2 cursor-pointer">
              <input
                type="radio"
                name="pageContextMode"
                checked={form.pageContextMode === 'window'}
                onChange={() => update('pageContextMode', 'window')}
                className="mt-0.5 border-gray-300 text-primary-600 focus:ring-primary-500"
              />
              <div>
                <span className="text-xs font-medium text-gray-700">片段 + 前后文（默认）</span>
                <p className="text-[10px] text-gray-400">
                  发送选中片段及其前后约 2000 字符，兼顾理解准确度与 token 成本
                </p>
              </div>
            </label>
            <label className="flex items-start gap-2 cursor-pointer">
              <input
                type="radio"
                name="pageContextMode"
                checked={form.pageContextMode === 'full'}
                onChange={() => update('pageContextMode', 'full')}
                className="mt-0.5 border-gray-300 text-primary-600 focus:ring-primary-500"
              />
              <div>
                <span className="text-xs font-medium text-gray-700">片段 + 完整正文</span>
                <p className="text-[10px] text-gray-400">
                  额外发送智能提取的完整正文（自动剔除导航等干扰），长页面 token 消耗较大
                </p>
              </div>
            </label>
            <label className="flex items-start gap-2 cursor-pointer">
              <input
                type="radio"
                name="pageContextMode"
                checked={form.pageContextMode === 'selection'}
                onChange={() => update('pageContextMode', 'selection')}
                className="mt-0.5 border-gray-300 text-primary-600 focus:ring-primary-500"
              />
              <div>
                <span className="text-xs font-medium text-gray-700">仅选中片段</span>
                <p className="text-[10px] text-gray-400">
                  只发送选中的文字，最省 token，但指代类问题可能答不准
                </p>
              </div>
            </label>
          </div>
          <p className="text-[10px] text-gray-400 mt-2">
            未选中文字时右键仅带标题与 URL；输入区的「附加当前页」与「总结当前页」会发送完整正文
          </p>
        </div>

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

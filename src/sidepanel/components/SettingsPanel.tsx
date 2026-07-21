import React, { useState, useEffect } from 'react';
import { useChat } from '../context/ChatContext';
import { Settings } from '../../shared/types';

interface Props {
  onClose: () => void;
}

export default function SettingsPanel({ onClose }: Props) {
  const { state, saveSettings, fetchModels } = useChat();
  const [form, setForm] = useState<Settings>(state.settings);
  const [models, setModels] = useState<string[]>([]);
  const [fetching, setFetching] = useState(false);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [saved, setSaved] = useState(false);

  // 当 background 下发 settings 后同步到表单（仅在没有本地未保存改动时）
  useEffect(() => {
    setForm(state.settings);
  }, [state.settings]);

  const update = <K extends keyof Settings>(key: K, value: Settings[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setSaved(false);
    setMsg(null);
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
      setModels(result.models);
      setMsg({ type: 'ok', text: `拉取到 ${result.models.length} 个模型` });
    } else {
      setMsg({ type: 'err', text: '后端未返回模型列表，可手动填写模型名' });
    }
  };

  const handleSave = () => {
    saveSettings(form);
    setSaved(true);
    setMsg({ type: 'ok', text: '已保存' });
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

        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="block text-xs font-medium text-gray-600">Model</label>
            <button
              onClick={handleFetchModels}
              disabled={fetching}
              className="text-[11px] text-primary-600 hover:text-primary-700 disabled:text-gray-400"
            >
              {fetching ? '拉取中...' : '拉取模型列表'}
            </button>
          </div>
          <input
            type="text"
            value={form.model}
            onChange={(e) => update('model', e.target.value)}
            placeholder="glm-5.1 / deepseek-chat / 手动填写"
            list="model-list"
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-transparent"
          />
          <datalist id="model-list">
            {models.map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
          <p className="text-[10px] text-gray-400 mt-1">
            可点击"拉取模型列表"自动填充，或直接手动输入
          </p>
        </div>

        <label className="flex items-start gap-2 cursor-pointer">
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

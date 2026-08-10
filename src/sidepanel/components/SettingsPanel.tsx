import React, { useState, useEffect, useRef } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { useChat } from '../context/ChatContext';
import { Settings, SavedModel } from '../../shared/types';

interface Props {
  onClose: () => void;
}

/** 添加/编辑模型的表单草稿 */
interface ModelDraft {
  id: string;
  alias: string;
  baseUrl: string;
  apiKey: string;
}

const EMPTY_DRAFT: ModelDraft = { id: '', alias: '', baseUrl: '', apiKey: '' };

const inputCls =
  'w-full rounded-lg border border-gray-300 px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-transparent';
const fieldLabelCls = 'block text-[10px] font-medium text-gray-500 mb-1';

/** 密码输入：带显示/隐藏切换 */
function SecretInput({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <input
        type={show ? 'text' : 'password'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        autoComplete="off"
        className={`${inputCls} pr-8`}
      />
      <button
        type="button"
        onClick={() => setShow((v) => !v)}
        className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-gray-400 hover:text-gray-600 transition-colors"
        title={show ? '隐藏' : '显示'}
      >
        {show ? (
          <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21"
            />
          </svg>
        ) : (
          <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
            />
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"
            />
          </svg>
        )}
      </button>
    </div>
  );
}

/** 设置页分区卡片 */
function Section({
  title,
  extra,
  children,
}: {
  title: string;
  extra?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-xl border border-gray-200 bg-white p-3.5">
      <div className="flex items-center justify-between mb-2.5">
        <h3 className="text-xs font-semibold text-gray-700">{title}</h3>
        {extra}
      </div>
      {children}
    </section>
  );
}

export default function SettingsPanel({ onClose }: Props) {
  const { state, saveSettings, fetchModels, testConnection } = useChat();
  const [form, setForm] = useState<Settings>(state.settings);
  // 拉取到的临时列表（未添加），点「添加」加入 savedModels
  const [fetchedModels, setFetchedModels] = useState<string[]>([]);
  const [fetching, setFetching] = useState(false);
  const [testing, setTesting] = useState(false);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [saved, setSaved] = useState(false);

  // 添加模型表单
  const [showAddForm, setShowAddForm] = useState(false);
  const [addDraft, setAddDraft] = useState<ModelDraft>(EMPTY_DRAFT);
  // 正在编辑的模型 uid 及其草稿
  const [editingUid, setEditingUid] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<Omit<ModelDraft, 'id'>>({
    alias: '',
    baseUrl: '',
    apiKey: '',
  });
  // 删除二次确认（按 uid，允许同名模型各自独立删除）
  const [confirmRemoveUid, setConfirmRemoveUid] = useState<string | null>(null);
  const confirmTimerRef = useRef<number | null>(null);
  // 标记本地是否有未保存改动，避免 background 下发的 SETTINGS_UPDATED 覆盖正在编辑的表单
  const dirtyRef = useRef(false);

  // 当 background 下发 settings 后同步到表单（仅在没有本地未保存改动时）
  useEffect(() => {
    if (!dirtyRef.current) {
      setForm(state.settings);
    }
  }, [state.settings]);

  useEffect(() => {
    return () => {
      if (confirmTimerRef.current) window.clearTimeout(confirmTimerRef.current);
    };
  }, []);

  const markDirty = () => {
    dirtyRef.current = true;
    setSaved(false);
    setMsg(null);
  };

  const update = <K extends keyof Settings>(key: K, value: Settings[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    markDirty();
  };

  /**
   * 配置数据序列化字节数预检：Chrome storage.local 单条 key 上限 8KB（QUOTA_BYTES_PER_ITEM），
   * 预留余量提前警告，避免保存到临界才失败。
   */
  const storageSizeWarning = (s: Settings): string | null => {
    try {
      const bytes = new Blob([JSON.stringify(s)]).size;
      if (bytes > 7500) {
        return `配置数据已达 ${(bytes / 1024).toFixed(1)}KB，接近 Chrome 单条存储上限（8KB）。请减少模型数量或清理「悬浮窗」隐藏站点，否则可能保存失败。`;
      }
    } catch {
      // 忽略序列化异常
    }
    return null;
  };

  /**
   * 模型类操作（增删改/激活）统一即时保存：以已保存 settings 为基底只覆盖模型字段。
   * 成功时同步本地表单；失败时回滚模型字段（保留其他未保存改动）并返回 false，
   * 由调用方决定是否继续（如保持编辑/添加表单打开）。
   */
  const commitModels = async (nextModels: SavedModel[], nextModel: string): Promise<boolean> => {
    const next: Settings = { ...state.settings, savedModels: nextModels, model: nextModel };
    const warn = storageSizeWarning(next);
    const result = await saveSettings(next);
    if (!result.ok) {
      setForm((prev) => ({
        ...prev,
        savedModels: state.settings.savedModels,
        model: state.settings.model,
      }));
      setMsg({ type: 'err', text: result.error || '保存失败' });
      return false;
    }
    if (warn) setMsg({ type: 'err', text: warn });
    setForm((prev) => ({ ...prev, savedModels: nextModels, model: nextModel }));
    return true;
  };

  // -------------------------------------------------------------------------
  // 模型：添加
  // -------------------------------------------------------------------------
  const handleAddModel = async () => {
    const id = addDraft.id.trim();
    if (!id) {
      setMsg({ type: 'err', text: '请填写模型 ID（必填）' });
      return;
    }
    // 允许重复 ID：不同网关/分组可能使用同名模型，靠 uid 区分实例
    const model: SavedModel = {
      uid: uuidv4(),
      id,
      ...(addDraft.alias.trim() ? { alias: addDraft.alias.trim() } : {}),
      ...(addDraft.baseUrl.trim() ? { baseUrl: addDraft.baseUrl.trim() } : {}),
      ...(addDraft.apiKey.trim() ? { apiKey: addDraft.apiKey.trim() } : {}),
    };
    // 尚无激活模型时自动激活刚添加的
    const nextModel = form.model || model.uid;
    const ok = await commitModels([...form.savedModels, model], nextModel);
    if (!ok) return; // 保存失败：保持表单打开，用户可修改后重试
    setShowAddForm(false);
    setAddDraft(EMPTY_DRAFT);
    setMsg({ type: 'ok', text: `已添加模型「${model.alias || model.id}」` });
  };

  // -------------------------------------------------------------------------
  // 模型：编辑
  // -------------------------------------------------------------------------
  const startEdit = (m: SavedModel) => {
    setEditingUid(m.uid);
    setEditDraft({ alias: m.alias || '', baseUrl: m.baseUrl || '', apiKey: m.apiKey || '' });
  };

  const saveEdit = async () => {
    if (!editingUid) return;
    const nextModels = form.savedModels.map((m) =>
      m.uid === editingUid
        ? {
            ...m,
            // 清空某字段 = 移除独立配置，回退使用全局默认
            ...(editDraft.alias.trim() ? { alias: editDraft.alias.trim() } : { alias: undefined }),
            ...(editDraft.baseUrl.trim() ? { baseUrl: editDraft.baseUrl.trim() } : { baseUrl: undefined }),
            ...(editDraft.apiKey.trim() ? { apiKey: editDraft.apiKey.trim() } : { apiKey: undefined }),
          }
        : m
    );
    const ok = await commitModels(nextModels, form.model);
    if (!ok) return; // 保存失败：保持编辑表单打开
    setEditingUid(null);
    setMsg({ type: 'ok', text: '模型配置已更新' });
  };

  // -------------------------------------------------------------------------
  // 模型：激活 / 删除
  // -------------------------------------------------------------------------
  const activateModel = async (uid: string) => {
    if (form.model === uid) return;
    const ok = await commitModels(form.savedModels, uid);
    if (ok) setMsg({ type: 'ok', text: '已切换激活模型' });
  };

  const requestRemoveModel = (uid: string) => {
    if (confirmRemoveUid === uid) {
      if (confirmTimerRef.current) window.clearTimeout(confirmTimerRef.current);
      setConfirmRemoveUid(null);
      void removeModel(uid);
    } else {
      setConfirmRemoveUid(uid);
      if (confirmTimerRef.current) window.clearTimeout(confirmTimerRef.current);
      confirmTimerRef.current = window.setTimeout(() => setConfirmRemoveUid(null), 2500);
    }
  };

  const removeModel = async (uid: string) => {
    if (editingUid === uid) setEditingUid(null);
    const nextModels = form.savedModels.filter((m) => m.uid !== uid);
    const nextModel = form.model === uid ? nextModels[0]?.uid || '' : form.model;
    const ok = await commitModels(nextModels, nextModel);
    if (ok) setMsg({ type: 'ok', text: '模型已删除' });
  };

  // -------------------------------------------------------------------------
  // 拉取 / 测试
  // -------------------------------------------------------------------------
  const handleFetchModels = async () => {
    if (!form.baseUrl.trim()) {
      setMsg({ type: 'err', text: '请先填写全局 Base URL' });
      return;
    }
    setFetching(true);
    setMsg(null);
    setFetchedModels([]);
    const result = await fetchModels(form.baseUrl.trim(), form.apiKey.trim());
    setFetching(false);
    if (result.error) {
      setMsg({ type: 'err', text: `拉取失败：${result.error}` });
    } else if (result.models && result.models.length > 0) {
      setFetchedModels(result.models);
      setMsg({ type: 'ok', text: `拉取到 ${result.models.length} 个模型，点「添加」加入列表` });
    } else {
      setMsg({ type: 'err', text: '后端未返回模型列表，可手动添加' });
    }
  };

  /**
   * 从拉取结果添加（继承全局配置，即无独立 baseUrl/apiKey）。
   * 「已添加」按 id 判断：拉取来自当前全局网关，同网关下同名模型即视为已添加。
   */
  const addFetched = async (id: string) => {
    if (form.savedModels.some((m) => m.id === id)) return;
    const model: SavedModel = { uid: uuidv4(), id };
    // 尚无激活模型时自动激活刚添加的
    const ok = await commitModels([...form.savedModels, model], form.model || model.uid);
    if (ok) setMsg({ type: 'ok', text: `已添加模型「${id}」` });
  };

  const runTest = async (baseUrl: string, apiKey: string) => {
    if (!baseUrl.trim()) {
      setMsg({ type: 'err', text: '请先填写 Base URL' });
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

  /** 编辑表单中的测试：优先用草稿配置，留空则回退全局 */
  const runEditTest = () => {
    const baseUrl = editDraft.baseUrl.trim() || form.baseUrl.trim();
    const apiKey = editDraft.apiKey.trim() || form.apiKey.trim();
    void runTest(baseUrl, apiKey);
  };

  const handleSave = async () => {
    const warn = storageSizeWarning(form);
    const result = await saveSettings(form);
    dirtyRef.current = false;
    if (!result.ok) {
      setSaved(false);
      setMsg({ type: 'err', text: result.error || '保存失败' });
      return;
    }
    if (warn) {
      setSaved(false);
      setMsg({ type: 'err', text: warn });
      return;
    }
    setSaved(true);
    setMsg({ type: 'ok', text: '已保存' });
  };

  // 恢复某站点悬浮窗显示：立即生效（独立于表单 dirty 流程）
  const restoreSite = async (site: string) => {
    const next: Settings = {
      ...state.settings,
      hiddenFabSites: state.settings.hiddenFabSites.filter((s) => s !== site),
    };
    const result = await saveSettings(next);
    if (!result.ok) {
      setMsg({ type: 'err', text: result.error || '保存失败' });
      return;
    }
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

      {/* 操作反馈：置于顶部，任何操作（添加/编辑模型、测试连接、保存）的提示都可见 */}
      {msg && (
        <p
          className={`text-xs mb-3 px-3 py-2 rounded-lg ${
            msg.type === 'ok'
              ? 'text-green-700 bg-green-50 border border-green-200'
              : 'text-red-700 bg-red-50 border border-red-200'
          }`}
        >
          {msg.text}
        </p>
      )}

      <div className="space-y-4">
        {/* ============ 全局 API 配置 ============ */}
        <Section title="API 配置（全局默认）">
          <div className="space-y-3">
            <div>
              <label className={fieldLabelCls}>Base URL</label>
              <input
                type="text"
                value={form.baseUrl}
                onChange={(e) => update('baseUrl', e.target.value)}
                placeholder="https://api.openai.com/v1"
                className={inputCls}
              />
            </div>
            <div>
              <label className={fieldLabelCls}>API Key</label>
              <SecretInput
                value={form.apiKey}
                onChange={(v) => update('apiKey', v)}
                placeholder="sk-..."
              />
            </div>
            <button
              onClick={() => void runTest(form.baseUrl, form.apiKey)}
              disabled={testing}
              className="text-[11px] text-primary-600 hover:text-primary-700 disabled:text-gray-400 transition-colors"
            >
              {testing ? '测试中...' : '测试连接'}
            </button>
            <p className="text-[10px] text-gray-400 leading-relaxed">
              全局配置作为各模型的默认值；模型可在下方单独覆盖 Base URL / API Key。
              修改后需点底部「保存设置」生效。
            </p>
          </div>
        </Section>

        {/* ============ 模型管理 ============ */}
        <Section
          title="模型管理"
          extra={
            <div className="flex items-center gap-3">
              <button
                onClick={handleFetchModels}
                disabled={fetching}
                className="text-[11px] text-gray-500 hover:text-primary-600 disabled:text-gray-400 transition-colors"
              >
                {fetching ? '拉取中...' : '从 API 拉取'}
              </button>
              {!showAddForm && (
                <button
                  onClick={() => {
                    setShowAddForm(true);
                    setEditingUid(null);
                  }}
                  className="flex items-center gap-1 text-[11px] font-medium text-primary-600 hover:text-primary-700 transition-colors"
                >
                  <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 4v16m8-8H4" />
                  </svg>
                  添加模型
                </button>
              )}
            </div>
          }
        >
          {/* 添加模型表单 */}
          {showAddForm && (
            <div className="mb-3 rounded-lg border border-primary-200 bg-primary-50/50 p-3">
              <p className="text-[10px] font-medium text-primary-700 mb-2">
                添加模型 —— 模型 ID 必填，其余留空则使用全局默认配置
              </p>
              <div className="space-y-2.5">
                <div>
                  <label className={fieldLabelCls}>
                    模型 ID <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={addDraft.id}
                    onChange={(e) => setAddDraft((d) => ({ ...d, id: e.target.value }))}
                    placeholder="如 gpt-4o / deepseek-chat"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className={fieldLabelCls}>显示名称（可选）</label>
                  <input
                    type="text"
                    value={addDraft.alias}
                    onChange={(e) => setAddDraft((d) => ({ ...d, alias: e.target.value }))}
                    placeholder="不填则显示模型 ID"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className={fieldLabelCls}>Base URL（可选）</label>
                  <input
                    type="text"
                    value={addDraft.baseUrl}
                    onChange={(e) => setAddDraft((d) => ({ ...d, baseUrl: e.target.value }))}
                    placeholder="https://api.example.com/v1"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className={fieldLabelCls}>API Key（可选）</label>
                  <SecretInput
                    value={addDraft.apiKey}
                    onChange={(v) => setAddDraft((d) => ({ ...d, apiKey: v }))}
                    placeholder="sk-..."
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 mt-3">
                <button
                  onClick={() => {
                    setShowAddForm(false);
                    setAddDraft(EMPTY_DRAFT);
                  }}
                  className="px-2.5 py-1 text-[11px] text-gray-500 hover:text-gray-700 transition-colors"
                >
                  取消
                </button>
                <button
                  onClick={handleAddModel}
                  className="px-2.5 py-1 text-[11px] font-medium rounded-md bg-primary-600 hover:bg-primary-700 text-white transition-colors"
                >
                  添加模型
                </button>
              </div>
            </div>
          )}

          {/* 拉取到的模型列表 */}
          {fetchedModels.length > 0 && (
            <div className="mb-3 rounded-lg border border-gray-200 bg-gray-50 max-h-44 overflow-y-auto">
              <p className="px-3 pt-2 text-[10px] text-gray-400">
                从 API 拉取到 {fetchedModels.length} 个模型，点击「添加」加入（使用全局配置）
              </p>
              {fetchedModels.map((m) => {
                const added = form.savedModels.some((x) => x.id === m);
                return (
                  <div
                    key={m}
                    className="flex items-center justify-between px-3 py-1.5 border-b border-gray-100 last:border-b-0"
                  >
                    <span className="text-xs text-gray-700 truncate flex-1 mr-2" title={m}>
                      {m}
                    </span>
                    <button
                      onClick={() => addFetched(m)}
                      disabled={added}
                      className={`shrink-0 text-[11px] px-2 py-0.5 rounded transition-colors ${
                        added
                          ? 'text-gray-400 cursor-not-allowed'
                          : 'text-primary-600 hover:bg-primary-50'
                      }`}
                    >
                      {added ? '已添加' : '添加'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {/* 模型列表 */}
          <div className="rounded-lg border border-gray-200 min-h-[40px]">
            {form.savedModels.length === 0 ? (
              <p className="text-[11px] text-gray-400 px-3 py-4 text-center">
                尚未添加任何模型，点击右上角「添加模型」或「从 API 拉取」开始配置
              </p>
            ) : (
              form.savedModels.map((m) => {
                const active = form.model === m.uid;
                const editing = editingUid === m.uid;
                const confirming = confirmRemoveUid === m.uid;
                return (
                  <div
                    key={m.uid}
                    className={`border-b border-gray-100 last:border-b-0 ${active ? 'bg-primary-50/40' : ''}`}
                  >
                    {/* 模型行 */}
                    <div className="flex items-center justify-between px-3 py-2">
                      <button
                        onClick={() => activateModel(m.uid)}
                        className="flex items-center gap-2 flex-1 min-w-0 text-left"
                        title={active ? '当前激活模型' : '点击设为激活模型'}
                      >
                        <span
                          className={`w-3 h-3 rounded-full shrink-0 border ${
                            active ? 'bg-primary-600 border-primary-600' : 'border-gray-300'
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
                          <span className="block text-[10px] text-gray-400 truncate" title={m.id}>
                            {m.id}
                            {!m.baseUrl && !m.apiKey && (
                              <span className="ml-1 text-gray-300">（使用全局配置）</span>
                            )}
                          </span>
                        </span>
                        {m.baseUrl && (
                          <span
                            className="shrink-0 text-[9px] px-1 py-0.5 rounded bg-blue-50 text-blue-600 border border-blue-100 ml-1"
                            title={m.baseUrl}
                          >
                            独立 URL
                          </span>
                        )}
                        {m.apiKey && (
                          <span
                            className="shrink-0 text-[9px] px-1 py-0.5 rounded bg-violet-50 text-violet-600 border border-violet-100 ml-1"
                            title="该模型使用独立的 API Key"
                          >
                            独立 Key
                          </span>
                        )}
                      </button>
                      <div className="flex items-center gap-0.5 shrink-0 ml-2">
                        <button
                          onClick={() => (editing ? setEditingUid(null) : startEdit(m))}
                          className={`p-1 rounded transition-colors ${
                            editing
                              ? 'text-primary-600 bg-primary-50'
                              : 'text-gray-400 hover:text-primary-600 hover:bg-primary-50'
                          }`}
                          title={editing ? '收起编辑' : '编辑配置'}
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
                          onClick={() => requestRemoveModel(m.uid)}
                          className={`px-1 py-0.5 rounded transition-all text-[10px] ${
                            confirming
                              ? 'bg-red-500 text-white px-1.5'
                              : 'text-gray-400 hover:text-red-500 hover:bg-red-50'
                          }`}
                          title={confirming ? '再次点击确认删除' : '删除模型'}
                        >
                          {confirming ? '确认删除?' : (
                            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                              <path
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                strokeWidth={2}
                                d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6M1 7h22M9 7V4a1 1 0 011-1h4a1 1 0 011 1v3"
                              />
                            </svg>
                          )}
                        </button>
                      </div>
                    </div>

                    {/* 编辑表单 */}
                    {editing && (
                      <div className="px-3 pb-3 pt-1 bg-white border-t border-gray-100">
                        <div className="rounded-lg border border-gray-200 bg-gray-50 p-3">
                          <div className="space-y-2.5">
                            <div>
                              <label className={fieldLabelCls}>模型 ID</label>
                              <input type="text" value={m.id} disabled className={`${inputCls} bg-gray-100 text-gray-400`} />
                            </div>
                            <div>
                              <label className={fieldLabelCls}>显示名称（留空显示模型 ID）</label>
                              <input
                                type="text"
                                value={editDraft.alias}
                                onChange={(e) => setEditDraft((d) => ({ ...d, alias: e.target.value }))}
                                placeholder={m.id}
                                className={inputCls}
                              />
                            </div>
                            <div>
                              <label className={fieldLabelCls}>Base URL（留空使用全局默认）</label>
                              <input
                                type="text"
                                value={editDraft.baseUrl}
                                onChange={(e) => setEditDraft((d) => ({ ...d, baseUrl: e.target.value }))}
                                placeholder={form.baseUrl || 'https://api.example.com/v1'}
                                className={inputCls}
                              />
                            </div>
                            <div>
                              <label className={fieldLabelCls}>API Key（留空使用全局默认）</label>
                              <SecretInput
                                value={editDraft.apiKey}
                                onChange={(v) => setEditDraft((d) => ({ ...d, apiKey: v }))}
                                placeholder={form.apiKey ? 'sk-****（使用全局 Key）' : 'sk-...'}
                              />
                            </div>
                          </div>
                          <div className="flex justify-between items-center mt-3">
                            <button
                              onClick={runEditTest}
                              disabled={testing}
                              className="text-[11px] text-primary-600 hover:text-primary-700 disabled:text-gray-400 transition-colors"
                            >
                              {testing ? '测试中...' : '测试连接'}
                            </button>
                            <div className="flex gap-2">
                              <button
                                onClick={() => setEditingUid(null)}
                                className="px-2.5 py-1 text-[11px] text-gray-500 hover:text-gray-700 transition-colors"
                              >
                                取消
                              </button>
                              <button
                                onClick={saveEdit}
                                className="px-2.5 py-1 text-[11px] font-medium rounded-md bg-primary-600 hover:bg-primary-700 text-white transition-colors"
                              >
                                保存
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
          <p className="text-[10px] text-gray-400 mt-1.5 leading-relaxed">
            点模型行设为激活；模型的增删改与激活即时生效，无需再点底部「保存设置」。
          </p>
        </Section>

        {/* ============ 页面上下文 ============ */}
        <Section title="选中文字问 AI 时的上下文">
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
        </Section>

        {/* ============ 悬浮窗管理 ============ */}
        <Section title="悬浮窗">
          <p className="text-[10px] text-gray-400 mb-2">
            点击页面悬浮图标左下角的小叉叉，可让该页面不再显示悬浮窗。
          </p>
          <div className="rounded-lg border border-gray-200 bg-gray-50 min-h-[40px]">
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
        </Section>

        <button
          onClick={handleSave}
          className={`w-full rounded-lg px-4 py-2.5 text-sm font-medium transition-colors ${
            saved ? 'bg-green-500 text-white' : 'bg-primary-600 hover:bg-primary-700 text-white'
          }`}
        >
          {saved ? '已保存' : '保存设置'}
        </button>
      </div>
    </div>
  );
}

import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Boxes, Check, SlidersHorizontal } from 'lucide-react';
import { isValidBaseUrl } from '../../shared/settings';
import type { SavedModel, Settings } from '../../shared/types';
import { useChat } from '../context/ChatContext';
import ModelSettings, { withModel } from './settings/ModelSettings';
import Preferences from './settings/Preferences';
import '../styles/settings.css';

type Draft = Partial<Omit<Settings, 'hiddenFabSites'>> & {
  editor?: SavedModel;
  siteEdits?: Record<string, boolean>;
};

const tabs = [
  { id: 'models', label: '模型服务', Icon: Boxes },
  { id: 'preferences', label: '使用偏好', Icon: SlidersHorizontal },
] as const;

export default function SettingsPanel({ onClose }: { onClose?: () => void }) {
  const { state: { settings }, saveSettings, notify } = useChat();
  const [tab, setTab] = useState<(typeof tabs)[number]['id']>('models');
  const [draft, setDraft] = useState<Draft>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const discardDialog = useRef<HTMLDialogElement>(null);
  const services = useRef<HTMLFieldSetElement>(null);

  // 只将本次添加和移除的域名叠加到其他窗口同步过来的最新列表上。
  const { editor, siteEdits = {}, ...fields } = draft;
  const edits: Partial<Settings> = { ...fields };
  if (draft.siteEdits) {
    const sites = new Set(settings.hiddenFabSites);
    for (const [site, hidden] of Object.entries(siteEdits)) {
      if (hidden) sites.add(site);
      else sites.delete(site);
    }
    edits.hiddenFabSites = [...sites];
  }
  const form = { ...settings, ...edits };
  // 「完成」和底部保存采用同一份编辑结果，包括还展开着的模型。
  const modelEdits = editor ? withModel(form, editor) : {};
  const changes: Partial<Settings> = { ...edits, ...modelEdits };
  if (changes.baseUrl !== undefined) changes.baseUrl = changes.baseUrl.trim();
  if (changes.apiKey !== undefined) changes.apiKey = changes.apiKey.trim();
  for (const key of Object.keys(changes) as (keyof Settings)[]) {
    if (JSON.stringify(changes[key]) === JSON.stringify(settings[key])) delete changes[key];
  }
  const dirty = Object.keys(changes).length > 0;

  useEffect(() => {
    if (onClose || !dirty) return;
    function confirmDiscard(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener('beforeunload', confirmDiscard);
    return () => window.removeEventListener('beforeunload', confirmDiscard);
  }, [onClose, dirty]);

  function update(patch: Draft) {
    setDraft(current => ({ ...current, ...patch }));
    setError('');
  }

  function reportError(name: string, message: string) {
    setTab('models');
    setError(message);
    requestAnimationFrame(() => {
      const field = services.current?.querySelector<HTMLInputElement>('input[name="' + name + '"]');
      const details = field?.closest('details');
      if (details) details.open = true;
      field?.focus();
    });
    return false;
  }

  function validateModel() {
    if (!editor) return true;
    if (!editor.id.trim()) return reportError('modelId', '请填写模型 ID，或取消本次模型编辑');
    if (editor.baseUrl?.trim() && !isValidBaseUrl(editor.baseUrl)) {
      return reportError('modelUrl', '请填写有效的模型专用地址，以 http:// 或 https:// 开头');
    }
    return true;
  }

  async function save() {
    if (!validateModel()) return;
    if (changes.baseUrl && !isValidBaseUrl(changes.baseUrl)) {
      return reportError('baseUrl', '请填写有效的服务地址，以 http:// 或 https:// 开头');
    }
    if (!dirty) return onClose?.();
    setSaving(true);
    setError('');
    const result = await saveSettings(changes);
    setSaving(false);
    if (!result.ok) return setError(result.error || '设置保存失败，请重试');
    notify('设置已保存');
    setDraft({});
    onClose?.();
  }

  return (
    <div className="settings-panel">
      <header className="settings-header">
        <div className="settings-heading">
          {onClose ? <button
            className="icon-button"
            title="返回对话"
            aria-label="返回对话"
            disabled={saving}
            onClick={() => dirty ? discardDialog.current?.showModal() : onClose()}
          >
            <ArrowLeft size={19} />
          </button> : <img src="/icons/icon.svg" width="32" height="32" alt="" />}
          <h1>{onClose ? '设置' : 'AI Sidebar'}</h1>
        </div>
        <nav className="settings-tabs" aria-label="设置分类">
          {tabs.map(({ id, label, Icon }) => (
            <button key={id} aria-pressed={tab === id} onClick={() => setTab(id)}>
              <Icon size={16} />{label}
            </button>
          ))}
        </nav>
      </header>

      <fieldset ref={services} className="settings-content" disabled={saving} hidden={tab !== 'models'}>
        {!onClose && <h2 className="settings-wrap settings-title">模型服务</h2>}
        <ModelSettings
          form={form}
          update={update}
          editor={editor}
          onFinish={() => {
            if (validateModel()) update({ ...modelEdits, editor: undefined });
          }}
        />
      </fieldset>
      <fieldset className="settings-content" disabled={saving} hidden={tab !== 'preferences'}>
        {!onClose && <h2 className="settings-wrap settings-title">使用偏好</h2>}
        <Preferences
          form={form}
          update={update}
          setSiteHidden={(site, hidden) => update({ siteEdits: { ...siteEdits, [site]: hidden } })}
        />
      </fieldset>

      <footer className="settings-footer">
        <div className="settings-wrap">
          {error && <p className="settings-error" role="alert">{error}</p>}
          <button className="primary-button" onClick={save} disabled={saving || (!onClose && !dirty)}>
            <Check size={17} />{saving ? '正在保存…' : '保存设置'}
          </button>
        </div>
      </footer>

      {onClose && <dialog className="settings-discard" ref={discardDialog} aria-labelledby="discard-title">
        <h2 id="discard-title">放弃未保存的更改？</h2>
        <p>返回对话后，本次修改会丢失。</p>
        <div className="settings-row">
          <button className="secondary-button" onClick={() => discardDialog.current?.close()}>继续编辑</button>
          <button className="primary-button" onClick={onClose}>放弃更改</button>
        </div>
      </dialog>}
    </div>
  );
}

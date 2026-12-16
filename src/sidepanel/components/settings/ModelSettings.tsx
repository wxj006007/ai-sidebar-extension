import { useEffect, useRef, useState } from 'react';
import { Boxes, ChevronDown, Pencil, Plus, Trash2 } from 'lucide-react';
import { v4 as uuid } from 'uuid';
import type { SavedModel, Settings } from '../../../shared/types';
import { effortLabel } from '../../../shared/reasoning';
import { isValidBaseUrl } from '../../../shared/settings';
import { useChat } from '../../context/ChatContext';
import EffortSelect from '../EffortSelect';
import Connection from './Connection';

export function withModel(settings: Settings, input: SavedModel) {
  const model = {
    ...input,
    id: input.id.trim(),
    alias: input.alias?.trim() || undefined,
    baseUrl: input.baseUrl?.trim() || undefined,
    apiKey: input.apiKey?.trim() || undefined,
  };
  const exists = settings.savedModels.some(item => item.uid === model.uid);
  const savedModels = exists
    ? settings.savedModels.map(item => item.uid === model.uid ? model : item)
    : [...settings.savedModels, model];
  return { savedModels, model: settings.model || model.uid };
}

interface Props {
  form: Settings;
  update: (changes: Partial<Settings> & { editor?: SavedModel }) => void;
  editor?: SavedModel;
  onFinish: () => void;
}

const resetEffort = { reasoningLevels: undefined, reasoningEffort: undefined };

function ModelEffort({ form, editor, change }: {
  form: Settings;
  editor: SavedModel;
  change: (patch: Partial<SavedModel>) => void;
}) {
  const { fetchModels } = useChat();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const id = editor.id.trim();
  const baseUrl = editor.baseUrl?.trim() || form.baseUrl.trim();
  const apiKey = editor.apiKey?.trim() || form.apiKey.trim();
  const latest = useRef(change);
  latest.current = change;
  const request = useRef(0);
  useEffect(() => {
    setBusy(false);
    setError('');
    return () => { request.current++; };
  }, [id, baseUrl, apiKey]);

  async function refresh() {
    const version = ++request.current;
    setBusy(true);
    setError('');
    const result = await fetchModels(baseUrl, apiKey);
    if (version !== request.current) return;
    setBusy(false);
    if (result.error) return setError(result.error);
    if (!result.models?.includes(id)) return setError('此服务的模型列表中找不到当前 ID');
    const levels = result.reasoningLevels?.[id];
    if (!Array.isArray(levels)) return setError('服务没有返回该模型的档位');
    latest.current({
      reasoningLevels: levels,
      reasoningEffort: levels.includes(editor.reasoningEffort ?? '') ? editor.reasoningEffort : undefined,
    });
  }

  let hint = '通用档位，请按服务支持情况选择';
  if (editor.reasoningLevels) {
    hint = editor.reasoningLevels.length ? '已读取服务支持的档位' : '此模型没有可选档位';
  }
  return <div>
    <EffortSelect model={editor} disabled={busy} onChange={effort => change({ reasoningEffort: effort || undefined })} />
    <div className="settings-row">
      <small>{hint}</small>
      <button className="settings-link" disabled={busy || !id || !isValidBaseUrl(baseUrl)} onClick={refresh}>
        {busy ? '读取中…' : '读取档位'}
      </button>
    </div>
    {error && <p role="alert" className="settings-error">{error}</p>}
  </div>;
}

function ModelEditor({ form, update, editor, onFinish }: Props & { editor: SavedModel }) {
  const editing = form.savedModels.some(model => model.uid === editor.uid);
  const [customApi, setCustomApi] = useState(Boolean(editor.baseUrl || editor.apiKey));
  const change = (patch: Partial<SavedModel>) => update({ editor: { ...editor, ...patch } });
  return (
    <div className="settings-editor">
      <label className="settings-field">
        模型 ID
        <input
          className="settings-input"
          name="modelId"
          autoFocus
          required
          spellCheck={false}
          value={editor.id}
          onChange={event => change({ id: event.target.value, ...resetEffort })}
          placeholder="例如 gpt-4o-mini"
        />
      </label>
      <label className="settings-field">
        显示名称（可选）
        <input
          className="settings-input"
          value={editor.alias || ''}
          onChange={event => change({ alias: event.target.value })}
          placeholder="默认显示模型 ID"
        />
      </label>
      <ModelEffort form={form} editor={editor} change={change} />
      <details open={customApi} onToggle={event => setCustomApi(event.currentTarget.open)}>
        <summary><ChevronDown size={16} />为此模型单独设置 API</summary>
        <Connection form={form} model={editor} onChange={patch => change({ ...patch, ...resetEffort })} />
      </details>
      <div className="settings-row">
        <button className="secondary-button" onClick={() => update({ editor: undefined })}>取消</button>
        <button className="primary-button" onClick={onFinish}>{editing ? '完成编辑' : '添加模型'}</button>
      </div>
    </div>
  );
}

function ModelList({ form, update }: Pick<Props, 'form' | 'update'>) {
  const [deleting, setDeleting] = useState<string>();

  function remove(uid: string) {
    const savedModels = form.savedModels.filter(model => model.uid !== uid);
    update({
      savedModels,
      model: form.model === uid ? savedModels[0]?.uid || '' : form.model,
    });
    setDeleting(undefined);
  }

  if (!form.savedModels.length) {
    return (
      <div className="settings-empty">
        <Boxes size={25} />
        <p>从服务获取模型，或手动输入模型 ID</p>
      </div>
    );
  }

  return (
    <div className="settings-list">
      {form.savedModels.map(model => {
        const label = model.alias || model.id;
        const detail = [model.alias && model.id, model.baseUrl, model.apiKey && '独立密钥',
          model.reasoningEffort && '思考强度 ' + effortLabel(model.reasoningEffort)].filter(Boolean).join(' · ');
        return (
          <div className="settings-model" key={model.uid}>
            <label title={label}>
              <input
                type="radio"
                name="active-model"
                checked={form.model === model.uid}
                onChange={() => update({ model: model.uid })}
              />
              <span>
                <span>{label}</span>
                {detail && <small title={detail}>{detail}</small>}
              </span>
            </label>
            {deleting === model.uid ? (
              <>
                <button className="settings-link" onClick={() => setDeleting(undefined)}>取消</button>
                <button className="settings-link settings-remove" onClick={() => remove(model.uid)}>确认删除</button>
              </>
            ) : (
              <>
                <button
                  className="icon-button"
                  title="编辑模型"
                  aria-label={`编辑模型 ${label}`}
                  onClick={() => update({ editor: model })}
                >
                  <Pencil size={15} />
                </button>
                <button
                  className="icon-button settings-remove"
                  title="删除模型"
                  aria-label={`删除模型 ${label}`}
                  onClick={() => setDeleting(model.uid)}
                >
                  <Trash2 size={16} />
                </button>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}

export default function ModelSettings(props: Props) {
  const { form, update, editor } = props;
  return (
    <div className="settings-wrap">
      <section>
        <h2>API 连接</h2>
        <p className="settings-hint">可接入 OpenAI 及兼容其接口的服务</p>
        <Connection
          form={form}
          onChange={patch => {
            const inherits = (item: SavedModel) => 'baseUrl' in patch ? !item.baseUrl : !item.apiKey;
            const changes: Parameters<typeof update>[0] = { ...patch };
            if (form.savedModels.some(item => inherits(item) && (item.reasoningLevels || item.reasoningEffort))) {
              changes.savedModels = form.savedModels.map(item => inherits(item) ? { ...item, ...resetEffort } : item);
            }
            if (editor && inherits(editor)) changes.editor = { ...editor, ...resetEffort };
            update(changes);
          }}
          onAdd={editor ? undefined : (id, reasoningLevels) => update(withModel(form, { uid: uuid(), id, reasoningLevels }))}
        />
      </section>
      <section>
        <div className="settings-row">
          <h2>{editor ? '模型配置' : '对话模型'}</h2>
          {!editor && (
            <button
              className="settings-link"
              onClick={() => update({ editor: { uid: uuid(), id: '' } })}
            >
              <Plus size={16} />手动添加
            </button>
          )}
        </div>
        {editor
          ? <ModelEditor {...props} editor={editor} />
          : <ModelList form={form} update={update} />}
      </section>
    </div>
  );
}

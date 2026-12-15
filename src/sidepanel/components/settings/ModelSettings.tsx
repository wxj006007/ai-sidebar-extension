import { useState } from 'react';
import { Boxes, ChevronDown, Pencil, Plus, Trash2 } from 'lucide-react';
import { v4 as uuid } from 'uuid';
import type { SavedModel, Settings } from '../../../shared/types';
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
          onChange={event => change({ id: event.target.value })}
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
      <details open={customApi} onToggle={event => setCustomApi(event.currentTarget.open)}>
        <summary><ChevronDown size={16} />为此模型单独设置 API</summary>
        <Connection form={form} model={editor} onChange={change} />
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
        const detail = [model.alias && model.id, model.baseUrl, model.apiKey && '独立密钥'].filter(Boolean).join(' · ');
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
          onChange={update}
          onAdd={editor ? undefined : id => update(withModel(form, { uid: uuid(), id }))}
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

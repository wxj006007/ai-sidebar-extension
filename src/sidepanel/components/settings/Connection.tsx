import { useId, useRef, useState } from 'react';
import {
  Activity, Check, ChevronDown, CircleCheck, Download, Eye, EyeOff, LockKeyhole, Plus, Search, X,
} from 'lucide-react';
import { isValidBaseUrl } from '../../../shared/settings';
import type { ModelCatalog, SavedModel, Settings } from '../../../shared/types';
import { useChat } from '../../context/ChatContext';
import { groupModels } from '../../modelGroups';

type Credentials = Pick<Settings, 'baseUrl' | 'apiKey'>;

interface Props {
  form: Settings;
  model?: SavedModel;
  onChange: (changes: Partial<Credentials>) => void;
  onAdd?: (id: string, levels?: string[]) => void;
}

interface Feedback extends Credentials, Partial<ModelCatalog> {
  error?: string;
  message?: string;
}

function Catalog({ models, saved, onAdd, onClose }: {
  models: string[];
  saved: SavedModel[];
  onAdd: (id: string) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const groups = groupModels(models.map(id => ({ id })), query);
  const searching = Boolean(query.trim());
  const added = new Set(saved.filter(model => !model.baseUrl && !model.apiKey).map(model => model.id));
  return (
    <div className="settings-catalog">
      <div className="settings-row">
        <Search size={16} />
        <input
          type="search"
          autoFocus
          aria-label="搜索模型"
          placeholder={'搜索 ' + models.length + ' 个模型或厂商'}
          value={query}
          onChange={event => setQuery(event.target.value)}
        />
        <button className="icon-button" aria-label="关闭模型列表" title="关闭模型列表" onClick={onClose}>
          <X size={16} />
        </button>
      </div>
      <div className="settings-results">
        {groups.map(group => {
          const heading = <><strong>{group.label}</strong><span className="catalog-count">{group.models.length}</span></>;
          const rows = group.models.map(({ id }) => (
            <button key={id} disabled={added.has(id)} onClick={() => onAdd(id)}>
              <span className="catalog-model-id" title={id}>{id}</span>
              {added.has(id) ? <><Check size={15} />已添加</> : <><Plus size={15} />添加</>}
            </button>
          ));
          return searching ? (
            <div className="catalog-group" role="group" aria-label={group.label} key={group.label}>
              <div className="catalog-group-heading">{heading}</div>
              {rows}
            </div>
          ) : (
            <details className="catalog-group" open={groups.length === 1} key={group.label}>
              <summary className="catalog-group-heading">
                <ChevronDown size={14} />{heading}
              </summary>
              {rows}
            </details>
          );
        })}
        {!groups.length && <p role="status">没有匹配的模型</p>}
      </div>
    </div>
  );
}

export default function Connection({ form, model, onChange, onAdd }: Props) {
  const { testConnection, fetchModels } = useChat();
  const keyId = useId();
  const urlInput = useRef<HTMLInputElement>(null);
  const [showKey, setShowKey] = useState(false);
  const [busy, setBusy] = useState<'test' | 'fetch'>();
  const [result, setResult] = useState<Feedback>();
  const inputs = model || form;
  const baseUrl = model?.baseUrl?.trim() || form.baseUrl.trim();
  const apiKey = model?.apiKey?.trim() || form.apiKey.trim();
  // 地址或密钥在请求期间可能改变，旧结果只适用于发起请求时的连接。
  const feedback = result?.baseUrl === baseUrl && result.apiKey === apiKey ? result : null;

  async function run(action: 'test' | 'fetch') {
    const connection = { baseUrl, apiKey };
    if (!isValidBaseUrl(baseUrl)) {
      setResult({ ...connection, error: baseUrl ? '请填写有效的 HTTP 或 HTTPS 地址' : '请先填写服务地址' });
      urlInput.current?.focus();
      return;
    }
    setBusy(action);
    setResult(undefined);
    if (action === 'test') {
      const { ok, error, modelCount } = await testConnection(baseUrl, apiKey);
      const message = modelCount === undefined ? '连接成功' : '连接成功，发现 ' + modelCount + ' 个模型';
      setResult({ ...connection, message, error: ok ? undefined : error || '连接失败' });
    } else {
      const { models, reasoningLevels, error } = await fetchModels(baseUrl, apiKey);
      setResult(models?.length
        ? { ...connection, models, reasoningLevels }
        : { ...connection, error: error || '服务未返回模型列表，请手动添加' }
      );
    }
    setBusy(undefined);
  }

  return (
    <div className="settings-connection">
      <label className="settings-field">
        <span>服务地址 <span className="settings-caption">Base URL</span></span>
        <input
          ref={urlInput}
          name={model ? 'modelUrl' : 'baseUrl'}
          className="settings-input"
          type="url"
          spellCheck={false}
          value={inputs.baseUrl || ''}
          onChange={event => onChange({ baseUrl: event.target.value })}
          placeholder={model ? '留空使用默认服务地址' : 'https://api.openai.com/v1'}
        />
      </label>
      <div className="settings-field">
        <div className="settings-row">
          <label htmlFor={keyId}>API Key</label>
          {!model && <span className="settings-caption"><LockKeyhole size={12} />仅保存在本机</span>}
        </div>
        <div className="settings-secret">
          <input
            id={keyId}
            className="settings-input"
            type={showKey ? 'text' : 'password'}
            autoComplete="off"
            spellCheck={false}
            value={inputs.apiKey || ''}
            onChange={event => onChange({ apiKey: event.target.value })}
            placeholder={model ? '留空使用默认 API Key' : '输入 API Key'}
          />
          <button
            className="icon-button"
            aria-label={showKey ? '隐藏 API Key' : '显示 API Key'}
            title={showKey ? '隐藏 API Key' : '显示 API Key'}
            onClick={() => setShowKey(!showKey)}
          >
            {showKey ? <EyeOff size={17} /> : <Eye size={17} />}
          </button>
        </div>
      </div>
      <div className="settings-row settings-connection-actions">
        <button className="secondary-button" disabled={!!busy} onClick={() => run('test')}>
          <Activity size={16} />{busy === 'test' ? '测试中…' : '测试连接'}
        </button>
        {!model && (
          <button className="secondary-button" disabled={!!busy || !onAdd} onClick={() => run('fetch')}>
            <Download size={16} />{busy === 'fetch' ? '获取中…' : '获取模型'}
          </button>
        )}
      </div>
      {feedback?.error ? (
        <p role="alert" className="settings-error">{feedback.error}</p>
      ) : feedback?.message && (
        <p role="status" className="settings-success"><CircleCheck size={15} />{feedback.message}</p>
      )}
      {feedback?.models && onAdd && (
        <Catalog
          models={feedback.models}
          saved={form.savedModels}
          onAdd={id => {
            const levels = feedback.reasoningLevels?.[id];
            onAdd(id, Array.isArray(levels) ? levels : undefined);
          }}
          onClose={() => setResult(undefined)}
        />
      )}
    </div>
  );
}

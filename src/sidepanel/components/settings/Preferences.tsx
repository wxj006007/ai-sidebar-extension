import { useState } from 'react';
import { siteHostname } from '../../../shared/settings';
import { Monitor, Moon, Sun } from 'lucide-react';
import { CONTEXT_WINDOW_RADIUS } from '../../../shared/context-format';
import type { Settings } from '../../../shared/types';

const themes = [
  { value: 'system', label: '跟随系统', Icon: Monitor },
  { value: 'light', label: '浅色', Icon: Sun },
  { value: 'dark', label: '深色', Icon: Moon },
] as const;

const pageTools = [
  { field: 'showFab', label: '网页悬浮按钮', hint: '点击打开侧栏，点 × 仅隐藏至本页刷新' },
  { field: 'showSelectionToolbar', label: '划词工具栏', hint: '选中文字后可提问、翻译或复制' },
] as const;

const contextOptions = [
  { value: 'selection', label: '仅选中文字', hint: '适合翻译或解释短句' },
  { value: 'window', label: '选中文字和前后文', hint: '前后各附带约 ' + CONTEXT_WINDOW_RADIUS + ' 个字符' },
  { value: 'full', label: '选中文字和网页正文', hint: '适合需要通读全文的问题' },
] as const;

interface Props {
  form: Settings;
  update: (changes: Partial<Settings>) => void;
  setSiteHidden: (site: string, hidden: boolean) => void;
}

export default function Preferences({ form, update, setSiteHidden }: Props) {
  const [address, setAddress] = useState('');
  const [error, setError] = useState('');

  function addSite() {
    const site = siteHostname(address);
    if (!site) return setError('请输入有效域名或 HTTP(S) 网址');
    if (form.hiddenFabSites.includes(site)) return setError('该域名已在列表中');
    setSiteHidden(site, true);
    setAddress('');
    setError('');
  }

  return (
    <div className="settings-wrap">
      <section>
        <h2>外观主题</h2>
        <div className="settings-themes">
          {themes.map(({ value, label, Icon }) => (
            <button
              key={value}
              aria-pressed={form.theme === value}
              onClick={() => update({ theme: value })}
            >
              <Icon size={18} />{label}
            </button>
          ))}
        </div>
      </section>

      <section>
        <h2>网页入口</h2>
        {pageTools.map(({ field, label, hint }) => (
          <label className="settings-tool" key={field}>
            <span>{label}<small>{hint}</small></span>
            <input
              role="switch"
              type="checkbox"
              checked={form[field]}
              onChange={event => update({ [field]: event.target.checked })}
            />
          </label>
        ))}
      </section>

      <section>
        <h2>划词提问时附带的内容</h2>
        <div className="settings-list">
          {contextOptions.map(({ value, label, hint }) => (
            <label key={value}>
              <input
                type="radio"
                name="page-context"
                checked={form.pageContextMode === value}
                onChange={() => update({ pageContextMode: value })}
              />
              <span>{label}<small>{hint}</small></span>
            </label>
          ))}
        </div>
      </section>

      <section>
        <h2>以下网站永不显示悬浮按钮</h2>
        <p className="settings-hint">粘贴网址或输入域名。保存后对该域名下所有页面生效，子域名需单独添加。</p>
        <form className="settings-row settings-site" onSubmit={event => { event.preventDefault(); addSite(); }}>
          <input className="settings-input" aria-label="网址或域名" placeholder="example.com" value={address}
            onChange={event => { setAddress(event.target.value); setError(''); }} />
          <button type="submit" className="secondary-button" disabled={!address.trim()}>添加</button>
        </form>
        {error && <p className="settings-error" role="alert">{error}</p>}
        {form.hiddenFabSites.map(site => (
          <div className="settings-row settings-site" key={site}>
            <span title={site}>{site}</span>
            <button className="settings-link" onClick={() => { setSiteHidden(site, false); setError(''); }}>恢复显示</button>
          </div>
        ))}
      </section>
    </div>
  );
}

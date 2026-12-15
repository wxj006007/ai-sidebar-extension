import { Monitor, Moon, Sun } from 'lucide-react';
import { CONTEXT_WINDOW_RADIUS } from '../../../shared/context-format';
import type { Settings } from '../../../shared/types';

const themes = [
  { value: 'system', label: '跟随系统', Icon: Monitor },
  { value: 'light', label: '浅色', Icon: Sun },
  { value: 'dark', label: '深色', Icon: Moon },
] as const;

const pageTools = [
  { field: 'showFab', label: '网页悬浮按钮', hint: '点击网页边缘的按钮打开侧边栏' },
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
  restoreSite: (site: string) => void;
}

export default function Preferences({ form, update, restoreSite }: Props) {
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
        <h2>已隐藏悬浮按钮的网站</h2>
        {!form.hiddenFabSites.length && <p className="settings-hint">暂无隐藏网站</p>}
        {form.hiddenFabSites.map(site => (
          <div className="settings-row settings-site" key={site}>
            <span title={site}>{site}</span>
            <button className="settings-link" onClick={() => restoreSite(site)}>恢复显示</button>
          </div>
        ))}
      </section>
    </div>
  );
}

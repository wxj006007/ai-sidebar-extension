import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Box, Check, ChevronDown, CirclePlus, Search, Settings2 } from 'lucide-react';
import { useChat } from '../context/ChatContext';
import { groupSavedModels } from '../modelGroups';

export function Popover({ label, button, children, className = '' }: {
  label: string; button: ReactNode; children: (close: () => void) => ReactNode; className?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    function dismiss(event: Event) {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    }
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false);
        ref.current?.querySelector('button')?.focus();
      }
    }
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('focusin', dismiss);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('focusin', dismiss);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);
  return (
    <div className={'popover ' + className} ref={ref}>
      <button className={className === 'model-switcher' ? 'model-trigger' : 'icon-button'}
        title={label} aria-label={label} aria-expanded={open} onClick={() => setOpen(!open)}>{button}</button>
      {open && <div className="popover-content">{children(() => setOpen(false))}</div>}
    </div>
  );
}

function ModelList({ close, manage }: { close: () => void; manage: () => void }) {
  const { state: { settings }, saveSettings } = useChat();
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const groups = groupSavedModels(settings.savedModels, query);
  async function activate(model: string) {
    if (model === settings.model) return close();
    setBusy(true);
    const result = await saveSettings({ model });
    setBusy(false);
    if (result.ok) close();
    else setError(result.error || '切换模型失败');
  }
  return <>
    {settings.savedModels.length > 4 && <label className="model-filter">
      <Search size={16} /><input placeholder="搜索模型" aria-label="搜索模型" value={query} autoFocus onChange={e => setQuery(e.target.value)} />
    </label>}
    <div className="model-list">
      {!groups.length && <p>没有匹配的模型</p>}
      {groups.map(group => (
        <div key={group.label} role={group.label ? 'group' : undefined} aria-label={group.label || undefined}>
          {group.label && <div className="model-group-heading">{group.label}</div>}
          {group.models.map(m => {
            const active = m.uid === settings.model;
            const label = m.alias || m.id;
            const duplicates = settings.savedModels.filter(item => (item.alias || item.id) === label);
            return <button key={m.uid} disabled={busy} aria-pressed={active} onClick={() => activate(m.uid)}
              title={[m.id, m.baseUrl || settings.baseUrl].join(' · ')}>
              <span>{label}</span>
              {duplicates.length > 1 && <small>#{duplicates.indexOf(m) + 1}</small>}
              {active && <Check size={16} />}
            </button>;
          })}
        </div>
      ))}
    </div>
    {error && <p className="model-error" role="alert">{error}</p>}
    <button className="manage-models" onClick={manage}><Settings2 size={16} />管理模型</button>
  </>;
}

export default function ModelSwitcher({ onOpenSettings }: { onOpenSettings: () => void }) {
  const { state: { settings } } = useChat();
  const current = settings.savedModels.find(m => m.uid === settings.model);
  if (!settings.savedModels.length) {
    return <button onClick={onOpenSettings} className="model-trigger"><CirclePlus size={16} />连接模型</button>;
  }
  const label = current?.alias || current?.id || '选择模型';
  return (
    <Popover className="model-switcher" label={'切换模型，当前为' + label}
      button={<><Box size={16} /><span>{label}</span><ChevronDown size={14} /></>}>
      {close => <ModelList close={close} manage={onOpenSettings} />}
    </Popover>
  );
}

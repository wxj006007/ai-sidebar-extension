import React, { useState, useRef, useEffect } from 'react';
import { useChat } from '../context/ChatContext';
import { Settings, SavedModel } from '../../shared/types';

interface Props {
  onOpenSettings: () => void;
}

export default function ModelSwitcher({ onOpenSettings }: Props) {
  const { state, saveSettings } = useChat();
  const { settings } = state;
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);

  // 点击外部关闭浮层
  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  const persist = (next: Partial<Settings>) => {
    saveSettings({ ...settings, ...next });
  };

  const activate = (m: SavedModel) => {
    persist({ model: m.id });
    setOpen(false);
  };

  const remove = (m: SavedModel, e: React.MouseEvent) => {
    e.stopPropagation();
    const nextModels = settings.savedModels.filter((x) => x.id !== m.id);
    const nextModel =
      settings.model === m.id ? nextModels[0]?.id || '' : settings.model;
    persist({ savedModels: nextModels, model: nextModel });
  };

  const activeModel = settings.savedModels.find((m) => m.id === settings.model);
  const currentLabel = activeModel?.alias || settings.model || '选择模型';

  return (
    <div className="relative" ref={wrapperRef}>
      <button
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-1 max-w-[180px] pl-2 pr-1.5 py-1 rounded-full hover:bg-gray-100 transition-colors"
        title={settings.model ? `切换模型（${settings.model}）` : '切换模型'}
      >
        <span className="w-1.5 h-1.5 rounded-full bg-gradient-to-br from-primary-500 to-violet-500 shrink-0" />
        <span className="text-xs text-gray-600 truncate" title={currentLabel}>
          {currentLabel}
        </span>
        <svg
          className={`w-3 h-3 text-gray-400 transition-transform shrink-0 ${open ? 'rotate-180' : ''}`}
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {open && (
        <div className="absolute left-0 bottom-full mb-2 w-60 rounded-xl border border-gray-200 bg-white shadow-lg z-50 overflow-hidden">
          <div className="px-3 py-2 border-b border-gray-100">
            <p className="text-[10px] font-medium text-gray-500 uppercase tracking-wide">切换模型</p>
          </div>

          <div className="max-h-64 overflow-y-auto">
            {settings.savedModels.length === 0 ? (
              <p className="text-xs text-gray-400 px-3 py-4 text-center">
                尚未收藏任何模型
              </p>
            ) : (
              settings.savedModels.map((m) => {
                const active = settings.model === m.id;
                const label = m.alias || m.id;
                return (
                  <div
                    key={m.id}
                    onClick={() => activate(m)}
                    className={`group flex items-center justify-between px-3 py-2 cursor-pointer transition-colors ${
                      active ? 'bg-primary-50' : 'hover:bg-gray-50'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      {active ? (
                        <svg
                          className="w-3.5 h-3.5 text-primary-600 shrink-0"
                          fill="none"
                          viewBox="0 0 24 24"
                          stroke="currentColor"
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={2}
                            d="M5 13l4 4L19 7"
                          />
                        </svg>
                      ) : (
                        <span className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <div className="min-w-0 flex-1">
                        <p
                          className={`text-xs truncate ${
                            active ? 'text-primary-700 font-medium' : 'text-gray-700'
                          }`}
                          title={m.id}
                        >
                          {label}
                        </p>
                        {m.alias && (
                          <p className="text-[10px] text-gray-400 truncate" title={m.id}>
                            {m.id}
                          </p>
                        )}
                      </div>
                    </div>
                    <button
                      onClick={(e) => remove(m, e)}
                      className="shrink-0 p-1 text-gray-300 opacity-0 group-hover:opacity-100 hover:text-red-500 transition-all"
                      title="删除"
                    >
                      <svg
                        className="w-3.5 h-3.5"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M6 18L18 6M6 6l12 12"
                        />
                      </svg>
                    </button>
                  </div>
                );
              })
            )}
          </div>

          <button
            onClick={() => {
              setOpen(false);
              onOpenSettings();
            }}
            className="w-full px-3 py-2 border-t border-gray-100 text-xs text-primary-600 hover:bg-primary-50 transition-colors text-left"
          >
            + 管理模型
          </button>
        </div>
      )}
    </div>
  );
}

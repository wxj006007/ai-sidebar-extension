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
  // 保存失败提示（浮层内展示）
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  // 删除二次确认：第一次点击进入确认态，2.5s 内再次点击才真正删除
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const confirmTimerRef = useRef<number | null>(null);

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

  // 浮层关闭时清理确认态与错误提示
  useEffect(() => {
    if (!open && confirmTimerRef.current) {
      window.clearTimeout(confirmTimerRef.current);
      setConfirmId(null);
      setErrorMsg(null);
    }
  }, [open]);

  useEffect(() => {
    return () => {
      if (confirmTimerRef.current) window.clearTimeout(confirmTimerRef.current);
    };
  }, []);

  /** 即时保存并等待回执；失败时在浮层内提示（UI 基于 settings 渲染，未保存的变更不会显示） */
  const persist = async (next: Partial<Settings>) => {
    const merged: Settings = { ...settings, ...next };
    const result = await saveSettings(merged);
    if (!result.ok) {
      setErrorMsg(result.error || '保存失败');
    } else {
      setErrorMsg(null);
    }
  };

  const activate = (m: SavedModel) => {
    persist({ model: m.id });
    setOpen(false);
  };

  const remove = (m: SavedModel) => {
    const nextModels = settings.savedModels.filter((x) => x.id !== m.id);
    const nextModel = settings.model === m.id ? nextModels[0]?.id || '' : settings.model;
    persist({ savedModels: nextModels, model: nextModel });
  };

  /** 删除二次确认：首次点击进入确认态，再次点击执行删除 */
  const requestRemove = (m: SavedModel, e: React.MouseEvent) => {
    e.stopPropagation();
    if (confirmId === m.id) {
      if (confirmTimerRef.current) window.clearTimeout(confirmTimerRef.current);
      setConfirmId(null);
      remove(m);
    } else {
      setConfirmId(m.id);
      if (confirmTimerRef.current) window.clearTimeout(confirmTimerRef.current);
      confirmTimerRef.current = window.setTimeout(() => setConfirmId(null), 2500);
    }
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
        <div className="absolute left-0 bottom-full mb-2 w-64 rounded-xl border border-gray-200 bg-white shadow-lg z-50 overflow-hidden">
          <div className="px-3 py-2 border-b border-gray-100">
            <p className="text-[10px] font-medium text-gray-500 uppercase tracking-wide">切换模型</p>
          </div>

          <div className="max-h-64 overflow-y-auto">
            {settings.savedModels.length === 0 ? (
              <p className="text-xs text-gray-400 px-3 py-4 text-center">
                尚未添加模型，点击下方「管理模型」添加
              </p>
            ) : (
              settings.savedModels.map((m) => {
                const active = settings.model === m.id;
                const label = m.alias || m.id;
                const confirming = confirmId === m.id;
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
                      onClick={(e) => requestRemove(m, e)}
                      className={`shrink-0 px-1.5 py-0.5 rounded transition-all text-[10px] ${
                        confirming
                          ? 'bg-red-500 text-white'
                          : 'text-gray-300 opacity-0 group-hover:opacity-100 hover:text-red-500'
                      }`}
                      title={confirming ? '再次点击确认删除' : '删除'}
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
                );
              })
            )}
          </div>

          {errorMsg && (
            <p className="px-3 py-1.5 text-[10px] text-red-600 bg-red-50 border-t border-red-100 leading-relaxed">
              {errorMsg}
            </p>
          )}

          <button
            onClick={() => {
              setOpen(false);
              onOpenSettings();
            }}
            className="w-full flex items-center gap-1.5 px-3 py-2 border-t border-gray-100 text-xs text-gray-600 hover:bg-gray-50 hover:text-primary-600 transition-colors text-left"
          >
            <svg
              className="w-3.5 h-3.5 text-gray-400"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"
              />
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
            </svg>
            管理模型
          </button>
        </div>
      )}
    </div>
  );
}

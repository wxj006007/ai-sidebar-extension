import React, { useState, useRef, useEffect } from 'react';
import { useChat } from '../context/ChatContext';
import ModelSwitcher from './ModelSwitcher';

interface Props {
  onOpenSettings: () => void;
}

/** 输入框空态最小高度（约两行，对齐主流 AI 产品比例） */
const MIN_TEXTAREA_HEIGHT = 60;
/** 输入框最大高度，超出后内部滚动 */
const MAX_TEXTAREA_HEIGHT = 160;

export default function ChatInput({ onOpenSettings }: Props) {
  const [text, setText] = useState('');
  const [attaching, setAttaching] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const { sendMessage, stopGeneration, state, clearPendingContext, attachCurrentPage, isConfigured, clearRestoredInput } = useChat();
  const isGenerating = state.generationStatus === 'generating';
  const pendingContext = state.pendingContext;

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    if (!text) {
      // 空态固定为最小高度：不经过 scrollHeight 测量，
      // 避免空内容时浏览器返回异常值导致高度漂移
      el.style.height = `${MIN_TEXTAREA_HEIGHT}px`;
      return;
    }
    // 非空：先归零再测量（scrollHeight 始终 ≥ clientHeight，
    // 用 'auto' 重置无法收缩到真实内容高度），随内容增长至上限后内部滚动
    el.style.height = '0px';
    el.style.height = Math.min(el.scrollHeight, MAX_TEXTAREA_HEIGHT) + 'px';
  }, [text]);

  // 右键带上下文进来时自动聚焦输入框
  useEffect(() => {
    if (pendingContext) {
      textareaRef.current?.focus();
    }
  }, [pendingContext]);

  // 回滚用户消息后恢复原文到输入框，便于修正重发
  useEffect(() => {
    if (state.restoredInput != null) {
      setText(state.restoredInput);
      clearRestoredInput();
      textareaRef.current?.focus();
    }
  }, [state.restoredInput, clearRestoredInput]);

  const handleSubmit = () => {
    if (isGenerating) {
      stopGeneration();
      return;
    }
    if (!text.trim()) return;
    sendMessage(text);
    setText(''); // 高度由上面的 effect 统一归零重测，无需手动重置
  };

  const handleAttachPage = async () => {
    setAttaching(true);
    await attachCurrentPage();
    setAttaching(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const placeholder = isGenerating
    ? 'AI 正在回复...'
    : isConfigured
    ? '输入消息...'
    : '请先在设置中配置 API';

  return (
    <div className="p-3 pt-1 bg-gray-50">
      <div className="rounded-2xl border border-gray-200 bg-white shadow-sm transition-shadow focus-within:border-primary-300 focus-within:ring-2 focus-within:ring-primary-100">
        {pendingContext && (
          <div className="mx-2 mt-2 rounded-lg bg-primary-50 border border-primary-100 px-2.5 py-1.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <p className="text-[10px] font-medium text-primary-700">
                  {pendingContext.selection ? '已选中网页片段' : '已附带当前页面（将发送正文）'}
                </p>
                {pendingContext.selection && (
                  <p className="text-xs text-gray-600 line-clamp-2 mt-0.5">
                    {pendingContext.selection}
                  </p>
                )}
                {pendingContext.title && (
                  <p className="text-[10px] text-gray-400 truncate mt-0.5">
                    来源: {pendingContext.title}
                  </p>
                )}
              </div>
              <button
                onClick={clearPendingContext}
                className="shrink-0 p-0.5 text-gray-400 hover:text-red-500 transition-colors"
                title="移除上下文"
              >
                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
          </div>
        )}
        <textarea
          ref={textareaRef}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          disabled={isGenerating}
          className="w-full resize-none bg-transparent px-3.5 pt-3 pb-1 text-sm focus:outline-none disabled:text-gray-400 min-h-[60px] max-h-[160px]"
          rows={1}
        />
        <div className="flex items-center justify-between gap-2 pl-2 pr-2 pb-2">
          <div className="flex items-center gap-1 min-w-0">
            <ModelSwitcher onOpenSettings={onOpenSettings} />
            {!pendingContext && (
              <button
                onClick={handleAttachPage}
                disabled={attaching || isGenerating}
                className="flex items-center gap-1 px-2 py-1 rounded-full text-xs text-gray-500 hover:bg-gray-100 hover:text-gray-700 disabled:opacity-50 transition-colors"
                title="把当前页面的正文作为上下文一起发送"
              >
                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
                  />
                </svg>
                {attaching ? '读取中...' : '附加当前页'}
              </button>
            )}
          </div>
          <button
            onClick={handleSubmit}
            title={isGenerating ? '停止生成' : '发送（Enter）'}
            className={`shrink-0 w-8 h-8 rounded-full flex items-center justify-center transition-colors ${
              isGenerating
                ? 'bg-red-500 hover:bg-red-600 text-white'
                : text.trim()
                ? 'bg-primary-600 hover:bg-primary-700 text-white'
                : 'bg-gray-100 text-gray-400 cursor-not-allowed'
            }`}
            disabled={!isGenerating && !text.trim()}
          >
            {isGenerating ? (
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" />
              </svg>
            ) : (
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 19V5M5 12l7-7 7 7" />
              </svg>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

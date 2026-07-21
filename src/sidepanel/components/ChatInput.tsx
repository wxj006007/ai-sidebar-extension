import React, { useState, useRef, useEffect } from 'react';
import { useChat } from '../context/ChatContext';

export default function ChatInput() {
  const [text, setText] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const { sendMessage, stopGeneration, state, clearPendingContext } = useChat();
  const isGenerating = state.generationStatus === 'generating';
  const pendingContext = state.pendingContext;

  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      textareaRef.current.style.height = Math.min(textareaRef.current.scrollHeight, 120) + 'px';
    }
  }, [text]);

  // 右键带上下文进来时自动聚焦输入框
  useEffect(() => {
    if (pendingContext) {
      textareaRef.current?.focus();
    }
  }, [pendingContext]);

  const handleSubmit = () => {
    if (isGenerating) {
      stopGeneration();
      return;
    }
    if (!text.trim()) return;
    sendMessage(text);
    setText('');
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  return (
    <div className="border-t border-gray-200 bg-white p-3">
      {pendingContext && (
        <div className="mb-2 rounded-lg bg-primary-50 border border-primary-200 px-3 py-2">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-medium text-primary-700">已选中网页片段</p>
              <p className="text-xs text-gray-600 line-clamp-2 mt-0.5">
                {pendingContext.selection}
              </p>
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
      <div className="flex items-end gap-2">
        <textarea
          ref={textareaRef}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={isGenerating ? 'AI 正在回复...' : '输入消息...'}
          disabled={isGenerating}
          className="flex-1 resize-none rounded-xl border border-gray-300 px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-transparent disabled:bg-gray-50 disabled:text-gray-400 max-h-[120px]"
          rows={1}
        />
        <button
          onClick={handleSubmit}
          className={`shrink-0 w-10 h-10 rounded-xl flex items-center justify-center transition-colors ${
            isGenerating
              ? 'bg-red-500 hover:bg-red-600 text-white'
              : text.trim()
              ? 'bg-primary-600 hover:bg-primary-700 text-white'
              : 'bg-gray-200 text-gray-400 cursor-not-allowed'
          }`}
          disabled={!isGenerating && !text.trim()}
        >
          {isGenerating ? (
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" />
            </svg>
          ) : (
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 19V5M5 12l7-7 7 7" />
            </svg>
          )}
        </button>
      </div>
      <p className="text-[10px] text-gray-400 mt-1.5 text-center">
        Enter 发送 · Shift+Enter 换行
      </p>
    </div>
  );
}

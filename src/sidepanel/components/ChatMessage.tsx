import React, { useState, useEffect } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter';
import { oneLight } from 'react-syntax-highlighter/dist/esm/styles/prism';
import { ChatMessage } from '../../shared/types';
import { useChat } from '../context/ChatContext';

interface ChatMessageProps {
  message: ChatMessage;
}

/**
 * 代码块渲染：语法高亮 + 右上角白底方形复制按钮。
 * 独立为模块级组件以持有 copied 状态（内联函数组件会随渲染重建丢状态）；
 * 复制反馈为图标切换（方块 → 绿勾），不显示文字。
 */
function CodeBlock({ className, children }: { className?: string; children?: React.ReactNode }) {
  const [copied, setCopied] = useState(false);
  const match = /language-(\w+)/.exec(className || '');
  const codeString = String(children).replace(/\n$/, '');

  if (!match) {
    return (
      <code className="bg-gray-100 px-1.5 py-0.5 rounded text-sm">{children}</code>
    );
  }

  const handleCopy = () => {
    navigator.clipboard.writeText(codeString);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="relative group">
      <div className="absolute right-2 top-2 opacity-0 group-hover:opacity-100 transition-opacity">
        <button
          onClick={handleCopy}
          title={copied ? '已复制' : '复制代码'}
          className="w-7 h-7 flex items-center justify-center rounded-md bg-white border border-gray-200 shadow-sm text-gray-500 hover:text-gray-700 hover:border-gray-300 transition-colors"
        >
          {copied ? (
            <svg className="w-3.5 h-3.5 text-green-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
            </svg>
          ) : (
            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <rect x="9" y="9" width="13" height="13" rx="2" strokeWidth={2} />
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"
              />
            </svg>
          )}
        </button>
      </div>
      <SyntaxHighlighter
        style={oneLight}
        language={match[1]}
        PreTag="div"
        className="rounded-lg !bg-gray-50 !p-3"
      >
        {codeString}
      </SyntaxHighlighter>
    </div>
  );
}

export default function ChatMessageBubble({ message }: ChatMessageProps) {
  const [copied, setCopied] = useState(false);
  const [showReasoning, setShowReasoning] = useState(true);
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const { rollbackToMessage } = useChat();
  const isUser = message.role === 'user';
  const hasReasoning = !!message.reasoning;

  // 流式结束后自动折叠思考区域
  useEffect(() => {
    if (!message.isStreaming && hasReasoning) {
      setShowReasoning(false);
    }
  }, [message.isStreaming, hasReasoning]);

  const handleCopy = () => {
    navigator.clipboard.writeText(message.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className={`flex group ${isUser ? 'justify-end' : 'justify-start'} mb-3`}>
      <div className={`message-bubble ${isUser ? 'message-user' : 'message-assistant'}`}>
        {!isUser && hasReasoning && (
          <div className="mb-2">
            <button
              onClick={() => setShowReasoning(!showReasoning)}
              className="flex items-center gap-1 text-[11px] text-gray-400 hover:text-gray-600 transition-colors"
            >
              <svg
                className={`w-3 h-3 transition-transform ${showReasoning ? 'rotate-90' : ''}`}
                fill="none" viewBox="0 0 24 24" stroke="currentColor"
              >
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
              </svg>
              {message.isStreaming ? '思考中...' : '思考过程'}
            </button>
            {showReasoning && (
              <div className="mt-1 p-2 bg-gray-100 rounded-lg text-[11px] text-gray-500 max-h-60 overflow-y-auto whitespace-pre-wrap border border-gray-200">
                {message.reasoning}
              </div>
            )}
          </div>
        )}
        {isUser ? (
          <div>
            {message.images && message.images.length > 0 && (
              <div className="flex flex-wrap justify-end gap-1.5 mb-1.5">
                {message.images.map((url, i) => (
                  <img
                    key={i}
                    src={url}
                    alt={`图片 ${i + 1}`}
                    className="max-w-[140px] max-h-[140px] object-cover rounded-lg border border-white/30 cursor-pointer hover:opacity-90 transition-opacity"
                    onClick={() => setPreviewImage(url)}
                  />
                ))}
              </div>
            )}
            {(message.displayContent || message.content) && (
              <p className="whitespace-pre-wrap">{message.displayContent || message.content}</p>
            )}
          </div>
        ) : (
          <div className="prose prose-sm max-w-none prose-p:my-1 prose-pre:my-2 prose-code:text-pink-600 prose-code:before:content-none prose-code:after:content-none">
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              components={{
                code({ className, children }) {
                  return <CodeBlock className={className}>{children}</CodeBlock>;
                },
              }}
            >
              {message.content}
            </ReactMarkdown>
          </div>
        )}

        {!message.isStreaming && (
          <div
            className={`flex justify-end items-center gap-2 mt-1.5 -mb-0.5 opacity-0 group-hover:opacity-100 transition-opacity ${
              isUser ? 'text-white' : ''
            }`}
          >
            {!isUser && (
              <button
                onClick={handleCopy}
                className="text-[11px] text-gray-400 hover:text-gray-600 transition-colors"
              >
                {copied ? '已复制' : '复制'}
              </button>
            )}
            {isUser && (
              <button
                onClick={() => rollbackToMessage(message.id)}
                title="回滚到此处：删除这条及之后的所有消息，并将原文恢复到输入框"
                className="flex items-center gap-0.5 text-[11px] text-white/60 hover:text-white transition-colors"
              >
                <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M9 14L4 9l5-5M4 9h10.5a5.5 5.5 0 015.5 5.5v0a5.5 5.5 0 01-5.5 5.5H11"
                  />
                </svg>
                回滚
              </button>
            )}
          </div>
        )}

        {message.isStreaming && (
          <div className="flex gap-1 mt-2">
            <span className="typing-dot" style={{ animationDelay: '0ms' }} />
            <span className="typing-dot" style={{ animationDelay: '200ms' }} />
            <span className="typing-dot" style={{ animationDelay: '400ms' }} />
          </div>
        )}
      </div>

      {/* 图片点击放大预览（data URL 无法新标签打开，用遮罩层预览） */}
      {previewImage && (
        <div
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4 cursor-zoom-out"
          onClick={() => setPreviewImage(null)}
        >
          <img
            src={previewImage}
            alt="图片预览"
            className="max-w-full max-h-full rounded-lg shadow-2xl"
          />
        </div>
      )}
    </div>
  );
}

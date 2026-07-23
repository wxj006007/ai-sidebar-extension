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

export default function ChatMessageBubble({ message }: ChatMessageProps) {
  const [copied, setCopied] = useState(false);
  const [showReasoning, setShowReasoning] = useState(true);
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
          <p className="whitespace-pre-wrap">{message.displayContent || message.content}</p>
        ) : (
          <div className="prose prose-sm max-w-none prose-p:my-1 prose-pre:my-2 prose-code:text-pink-600 prose-code:before:content-none prose-code:after:content-none">
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              components={{
                code({ className, children, ...props }) {
                  const match = /language-(\w+)/.exec(className || '');
                  const codeString = String(children).replace(/\n$/, '');

                  if (match) {
                    return (
                      <div className="relative group">
                        <div className="absolute right-2 top-2 opacity-0 group-hover:opacity-100 transition-opacity">
                          <button
                            onClick={() => {
                              navigator.clipboard.writeText(codeString);
                            }}
                            className="px-2 py-1 text-xs bg-gray-700 text-white rounded hover:bg-gray-600"
                          >
                            复制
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
                  return (
                    <code className="bg-gray-100 px-1.5 py-0.5 rounded text-sm" {...props}>
                      {children}
                    </code>
                  );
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
            <button
              onClick={() => rollbackToMessage(message.id)}
              title="回滚到此处：删除这条及之后的所有消息"
              className={`flex items-center gap-0.5 text-[11px] transition-colors ${
                isUser
                  ? 'text-white/60 hover:text-white'
                  : 'text-gray-400 hover:text-gray-600'
              }`}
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
    </div>
  );
}

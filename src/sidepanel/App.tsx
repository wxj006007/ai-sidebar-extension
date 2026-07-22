import React, { useRef, useEffect, useState } from 'react';
import { ChatProvider, useChat } from './context/ChatContext';
import ChatMessageBubble from './components/ChatMessage';
import ChatInput from './components/ChatInput';
import ConversationList from './components/ConversationList';
import SettingsPanel from './components/SettingsPanel';
import { ConnectionStatus } from '../shared/types';

const statusDot: Record<ConnectionStatus, { color: string; label: string }> = {
  unconfigured: { color: 'bg-gray-300', label: '未配置' },
  ready: { color: 'bg-blue-500', label: '已就绪' },
  connected: { color: 'bg-green-500', label: '已连接' },
  error: { color: 'bg-red-500', label: '连接错误' },
};

function EmptyState({ onOpenSettings }: { onOpenSettings: () => void }) {
  const { isConfigured, summarizeCurrentPage } = useChat();
  return (
    <div className="flex-1 flex flex-col items-center justify-center text-center px-6">
      <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-primary-500 to-violet-500 flex items-center justify-center mb-3 shadow-sm">
        <svg className="w-6 h-6 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z" />
        </svg>
      </div>
      <h3 className="text-sm font-semibold text-gray-800 mb-1">有什么可以帮你？</h3>
      <p className="text-xs text-gray-400 max-w-[240px] leading-relaxed">
        {isConfigured
          ? '输入消息开始对话，或选中网页文字后右键"问 AI"'
          : '配置 API 后即可开始对话'}
      </p>
      {isConfigured ? (
        <button
          onClick={summarizeCurrentPage}
          className="mt-3 px-3 py-1.5 text-xs font-medium text-primary-600 bg-primary-50 hover:bg-primary-100 rounded-lg transition-colors flex items-center gap-1.5"
        >
          <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
          </svg>
          总结当前页
        </button>
      ) : (
        <button
          onClick={onOpenSettings}
          className="mt-3 px-3 py-1.5 text-xs font-medium text-primary-600 bg-primary-50 hover:bg-primary-100 rounded-lg transition-colors"
        >
          去配置 API
        </button>
      )}
    </div>
  );
}

function ChatArea({ onOpenSettings }: { onOpenSettings: () => void }) {
  const { currentConversation, state } = useChat();
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messageCount = currentConversation?.messages.length ?? 0;

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [currentConversation?.messages]);

  return (
    <div className="flex-1 overflow-y-auto flex flex-col">
      {state.connectionStatus === 'error' && (
        <button
          onClick={onOpenSettings}
          className="mx-4 mt-3 px-3 py-2 rounded-lg bg-red-50 border border-red-100 text-xs text-red-600 text-left hover:bg-red-100 transition-colors"
        >
          连接出错，点击检查 API 配置
        </button>
      )}
      {messageCount === 0 ? (
        <EmptyState onOpenSettings={onOpenSettings} />
      ) : (
        <div className="px-4 py-4">
          {currentConversation?.messages.map((message) => (
            <ChatMessageBubble key={message.id} message={message} />
          ))}
          <div ref={messagesEndRef} />
        </div>
      )}
    </div>
  );
}

function Header({
  view,
  onToggleSettings,
  onNewChat,
  onSwitchedConversation,
}: {
  view: 'chat' | 'settings';
  onToggleSettings: () => void;
  onNewChat: () => void;
  onSwitchedConversation: () => void;
}) {
  const { state } = useChat();
  const currentTitle =
    state.conversations.find((c) => c.id === state.currentConversationId)?.title || '新对话';
  const dot = statusDot[state.connectionStatus];

  return (
    <div className="flex items-center justify-between pl-2 pr-2 py-2 bg-white border-b border-gray-200 gap-1">
      <ConversationList onSwitched={onSwitchedConversation} />
      <div className="flex items-center gap-1.5 min-w-0 flex-1 justify-center">
        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dot.color}`} title={dot.label} />
        <h1 className="text-[13px] font-medium text-gray-700 truncate" title={currentTitle}>
          {view === 'settings' ? '设置' : currentTitle}
        </h1>
      </div>
      <div className="flex items-center gap-0.5 shrink-0">
        <button
          onClick={onNewChat}
          className="p-1.5 text-gray-500 hover:text-primary-600 hover:bg-primary-50 rounded-lg transition-colors"
          title="新建对话"
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
          </svg>
        </button>
        <button
          onClick={onToggleSettings}
          className={`p-1.5 rounded-lg transition-colors ${
            view === 'settings'
              ? 'text-primary-600 bg-primary-50'
              : 'text-gray-500 hover:text-primary-600 hover:bg-primary-50'
          }`}
          title={view === 'settings' ? '返回对话' : '设置'}
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"
            />
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
          </svg>
        </button>
      </div>
    </div>
  );
}

function SidebarShell() {
  const [view, setView] = useState<'chat' | 'settings'>('chat');
  const { createNewConversation } = useChat();

  const handleNewChat = () => {
    createNewConversation();
    setView('chat'); // 无论当前在哪个页面，新建对话后都直接进入对话页
  };

  return (
    <div className="h-full flex flex-col bg-gray-50">
      <Header
        view={view}
        onToggleSettings={() => setView((v) => (v === 'settings' ? 'chat' : 'settings'))}
        onNewChat={handleNewChat}
        onSwitchedConversation={() => setView('chat')}
      />
      {view === 'settings' ? (
        <SettingsPanel onClose={() => setView('chat')} />
      ) : (
        <>
          <ChatArea onOpenSettings={() => setView('settings')} />
          <ChatInput onOpenSettings={() => setView('settings')} />
        </>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ChatProvider>
      <SidebarShell />
    </ChatProvider>
  );
}

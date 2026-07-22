import React, { useRef, useEffect, useState } from 'react';
import { ChatProvider, useChat } from './context/ChatContext';
import StatusBar from './components/StatusBar';
import ChatMessageBubble from './components/ChatMessage';
import ChatInput from './components/ChatInput';
import ConversationList from './components/ConversationList';
import SettingsPanel from './components/SettingsPanel';
import ModelSwitcher from './components/ModelSwitcher';

function ChatArea() {
  const { currentConversation, isConfigured } = useChat();
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [currentConversation?.messages]);

  return (
    <div className="flex-1 overflow-y-auto px-4 py-4">
      {currentConversation?.messages.length === 0 ? (
        <div className="h-full flex flex-col items-center justify-center text-center">
          <div className="w-16 h-16 rounded-2xl bg-primary-100 flex items-center justify-center mb-4">
            <svg className="w-8 h-8 text-primary-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z" />
            </svg>
          </div>
          <h3 className="text-lg font-semibold text-gray-800 mb-1">AI Sidebar</h3>
          <p className="text-sm text-gray-500 max-w-[220px]">
            {isConfigured
              ? '输入消息开始对话，或在网页选中文字右键"问 AI"'
              : '请先点击右上角设置按钮配置 API'}
          </p>
        </div>
      ) : (
        <>
          {currentConversation?.messages.map((message) => (
            <ChatMessageBubble key={message.id} message={message} />
          ))}
          <div ref={messagesEndRef} />
        </>
      )}
    </div>
  );
}

function Header({ onOpenSettings }: { onOpenSettings: () => void }) {
  const { state, createNewConversation } = useChat();
  const currentTitle =
    state.conversations.find((c) => c.id === state.currentConversationId)?.title || 'AI Sidebar';

  return (
    <div className="flex items-center justify-between px-4 py-3 bg-white border-b border-gray-200 gap-2">
      <ConversationList />
      <div className="flex items-center gap-2 min-w-0 flex-1 justify-center">
        <ModelSwitcher onOpenSettings={onOpenSettings} />
        <h1 className="text-sm font-semibold text-gray-800 truncate max-w-[100px]" title={currentTitle}>
          {currentTitle}
        </h1>
      </div>
      <div className="flex items-center gap-1 shrink-0">
        <button
          onClick={onOpenSettings}
          className="p-1.5 text-gray-500 hover:text-primary-600 hover:bg-primary-50 rounded-lg transition-colors"
          title="设置"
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
        <button
          onClick={createNewConversation}
          className="p-1.5 text-gray-500 hover:text-primary-600 hover:bg-primary-50 rounded-lg transition-colors"
          title="新建对话"
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
          </svg>
        </button>
      </div>
    </div>
  );
}

function SidebarShell() {
  const [view, setView] = useState<'chat' | 'settings'>('chat');

  return (
    <div className="h-full flex flex-col bg-gray-50">
      <Header onOpenSettings={() => setView('settings')} />
      <StatusBar />
      {view === 'settings' ? (
        <SettingsPanel onClose={() => setView('chat')} />
      ) : (
        <>
          <ChatArea />
          <ChatInput />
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

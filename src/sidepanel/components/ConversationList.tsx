import React, { useState } from 'react';
import { useChat } from '../context/ChatContext';

interface Props {
  /** 选中/新建对话后回调（用于从设置页跳回对话页） */
  onSwitched?: () => void;
}

export default function ConversationList({ onSwitched }: Props) {
  const { state, dispatch, createNewConversation } = useChat();
  const [isOpen, setIsOpen] = useState(false);

  // 历史列表只展示有内容的对话；0 条消息的「新对话」只是占位，不是历史
  const historyConversations = state.conversations.filter((c) => c.messages.length > 0);

  const handleSwitch = (id: string) => {
    dispatch({ type: 'SWITCH_CONVERSATION', conversationId: id });
    setIsOpen(false);
    onSwitched?.();
  };

  const handleNew = () => {
    createNewConversation();
    setIsOpen(false);
    onSwitched?.();
  };

  const handleDelete = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    dispatch({ type: 'DELETE_CONVERSATION', conversationId: id });
  };

  return (
    <div className="relative">
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="flex items-center gap-1 px-2 py-1.5 text-gray-500 hover:text-gray-700 hover:bg-gray-100 rounded-lg transition-colors"
        title="对话列表"
      >
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h7" />
        </svg>
        <span className="text-xs text-gray-400">{historyConversations.length}</span>
      </button>

      {isOpen && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setIsOpen(false)} />
          <div className="absolute left-0 top-full mt-1 z-20 w-64 bg-white rounded-xl shadow-lg border border-gray-200 py-2 max-h-[300px] overflow-y-auto">
            <button
              onClick={handleNew}
              className="w-full px-4 py-2 text-left text-sm text-primary-600 hover:bg-primary-50 flex items-center gap-2"
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
              </svg>
              新建对话
            </button>

            <div className="border-t border-gray-100 my-1" />

            {historyConversations.map((conv) => (
              <div
                key={conv.id}
                onClick={() => handleSwitch(conv.id)}
                className={`group px-4 py-2.5 cursor-pointer hover:bg-gray-50 flex items-center justify-between ${
                  conv.id === state.currentConversationId ? 'bg-primary-50' : ''
                }`}
              >
                <div className="flex-1 min-w-0">
                  <p className="text-sm text-gray-800 truncate">{conv.title}</p>
                  <p className="text-[10px] text-gray-400">
                    {conv.messages.length} 条消息 · {new Date(conv.updatedAt).toLocaleDateString('zh-CN')}
                  </p>
                </div>
                <button
                  onClick={(e) => handleDelete(e, conv.id)}
                  className="p-1 text-gray-400 hover:text-red-500 opacity-0 group-hover:opacity-100 transition-opacity"
                  title="删除对话"
                >
                  <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
            ))}

            {historyConversations.length === 0 && (
              <p className="px-4 py-3 text-sm text-gray-400 text-center">暂无历史对话</p>
            )}
          </div>
        </>
      )}
    </div>
  );
}

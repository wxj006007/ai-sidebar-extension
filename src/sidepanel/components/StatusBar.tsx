import React from 'react';
import { useChat } from '../context/ChatContext';
import { ConnectionStatus } from '../../shared/types';

const statusConfig: Record<ConnectionStatus, { label: string; color: string; dotColor: string }> = {
  unconfigured: { label: '未配置', color: 'text-gray-500', dotColor: 'bg-gray-400' },
  ready: { label: '已就绪', color: 'text-blue-700', dotColor: 'bg-blue-500' },
  connected: { label: '已连接', color: 'text-green-700', dotColor: 'bg-green-500' },
  error: { label: '连接错误', color: 'text-red-700', dotColor: 'bg-red-500' },
};

export default function StatusBar() {
  const { state } = useChat();
  const config = statusConfig[state.connectionStatus];

  return (
    <div className="flex items-center justify-between px-4 py-2 bg-white border-b border-gray-200">
      <div className="flex items-center gap-2">
        <div className={`w-2 h-2 rounded-full ${config.dotColor}`} />
        <span className={`text-xs font-medium ${config.color}`}>{config.label}</span>
      </div>
      <span className="text-xs text-gray-400 truncate max-w-[140px]" title={state.settings.model || ''}>
        {state.settings.model || 'AI 助手'}
      </span>
    </div>
  );
}

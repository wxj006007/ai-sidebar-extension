import { useEffect, useRef } from 'react';
import { MessageType, type ExtensionMessage } from '../../shared/types';
import type { PanelPlatform, PanelPort } from '../platform';

// 设置回执、拉取模型、采集网页各自等待自己的 requestId。流式回复交由 reducer 按 id 校验。
export function usePanelPort(
  platform: PanelPlatform,
  onMessage: (message: ExtensionMessage) => void,
  onDisconnect: () => void,
) {
  const port = useRef<PanelPort | null>(null);
  const pending = useRef(new Map<string, (response: ExtensionMessage | null) => void>());
  const callbacks = useRef({ onMessage, onDisconnect });
  callbacks.current = { onMessage, onDisconnect };

  useEffect(() => {
    let closed = false;
    let timer: number;
    const cancelRequests = () => {
      for (const resolve of pending.current.values()) resolve(null);
    };
    function connect() {
      port.current = platform.connect(message => {
        if (closed) return;
        if (message.requestId) pending.current.get(message.requestId)?.(message);
        callbacks.current.onMessage(message);
      }, () => {
        if (closed) return;
        port.current = null;
        cancelRequests();
        callbacks.current.onDisconnect();
        timer = window.setTimeout(connect, 300);
      });
      port.current.send({ type: MessageType.GET_SETTINGS });
    }
    connect();
    return () => {
      closed = true;
      window.clearTimeout(timer);
      cancelRequests();
      port.current?.close();
    };
  }, [platform]);

  function send(message: ExtensionMessage): boolean {
    if (!port.current) return false;
    try {
      port.current.send(message);
      return true;
    } catch {
      return false;
    }
  }

  function request(type: MessageType, payload?: unknown) {
    return new Promise<ExtensionMessage | null>(resolve => {
      const requestId = crypto.randomUUID();
      const finish = (message: ExtensionMessage | null) => {
        pending.current.delete(requestId);
        window.clearTimeout(timer);
        resolve(message);
      };
      const timer = window.setTimeout(() => finish(null), 20000);
      pending.current.set(requestId, finish);
      if (!send({ type, requestId, payload })) finish(null);
    });
  }
  return { send, request };
}

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowRight, History, Settings, SquarePen, X } from 'lucide-react';
import { useChat } from './context/ChatContext';
import ChatMessageBubble from './components/ChatMessage';
import ChatInput from './components/ChatInput';
import ConversationList from './components/ConversationList';
import SettingsPanel from './components/SettingsPanel';
import QuickTools from './components/QuickTools';

function Welcome({ openSettings }: { openSettings: () => void }) {
  const { isConfigured } = useChat();
  return (
    <div className="welcome">
      <div className="welcome-content">
        <div className="mascot" aria-hidden="true">
          <span className="orbit" />
          <i className="spark violet" /><i className="spark blue" /><i className="spark gold" />
          <img src="/icons/icon.svg" alt="" />
        </div>
        <h2>今天想聊点什么？</h2>
        {isConfigured
          ? <p>从一个问题开始，或试试这些快捷工具</p>
          : <button className="connect-link" onClick={openSettings}>连接你的 AI 模型，开始对话<ArrowRight size={15} /></button>}
        <QuickTools />
      </div>
    </div>
  );
}

function Thread({ openSettings }: { openSettings: () => void }) {
  const { state, currentConversation, resend, isConfigured } = useChat();
  const { messages } = currentConversation;
  const reply = state.generatingConversationId === currentConversation.id ? state.reply : null;
  const container = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const [away, setAway] = useState(false);
  const last = messages[messages.length - 1];
  const question = last?.role === 'user' ? last : messages[messages.length - 2];

  function toEnd() {
    const el = container.current;
    if (el) el.scrollTop = el.scrollHeight;
    follow.current = true;
    setAway(false);
  }
  useLayoutEffect(() => {
    if (follow.current || (last?.role === 'user' && reply && !reply.content && !reply.reasoning)) toEnd();
  }, [messages, reply]);

  if (!messages.length) return <Welcome openSettings={openSettings} />;
  return (
    <div className="thread-frame">
      <div className="thread" ref={container} onScroll={event => {
        const el = event.currentTarget;
        follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
        setAway(!follow.current);
      }}>
        <div className="timeline">
          {messages.map(message => (
            <ChatMessageBubble key={message.id} message={message} openSettings={openSettings}
              retry={!state.reply && message === last && question?.role === 'user'
                ? () => isConfigured ? resend(question.id) : openSettings() : undefined} />
          ))}
          {reply && <ChatMessageBubble key={reply.id} message={reply} openSettings={openSettings} />}
        </div>
      </div>
      {away && <button className="icon-button to-end" title="回到最新消息" onClick={toEnd}><ArrowDown size={17} /></button>}
    </div>
  );
}

type View = 'chat' | 'history' | 'settings';

export default function App({ standalone }: { standalone: boolean }) {
  const [view, setView] = useState<View>(standalone ? 'settings' : 'chat');
  const { state, currentConversation, createNewConversation, notify, historyError } = useChat();
  const openSettings = () => setView('settings');
  function openOptions() {
    if (!globalThis.chrome?.runtime?.openOptionsPage) return openSettings();
    void chrome.runtime.openOptionsPage().catch(openSettings);
  }
  const close = () => setView('chat');
  const title = currentConversation.messages.length ? currentConversation.title : 'AI Sidebar';

  useLayoutEffect(() => {
    const theme = state.settings.theme;
    const scheme = matchMedia('(prefers-color-scheme: dark)');
    const update = () => {
      document.documentElement.dataset.theme = theme === 'system' ? (scheme.matches ? 'dark' : 'light') : theme;
    };
    update();
    if (theme !== 'system') return;
    scheme.addEventListener('change', update);
    return () => scheme.removeEventListener('change', update);
  }, [state.settings.theme]);

  useEffect(() => {
    if (standalone) return;
    function shortcuts(event: KeyboardEvent) {
      if (view === 'settings' || document.querySelector('dialog[open]')) return;
      if (event.key === 'Escape' && view === 'history') close();
      if (!event.shiftKey || !(event.metaKey || event.ctrlKey) || event.code !== 'KeyO') return;
      event.preventDefault();
      createNewConversation();
      close();
    }
    window.addEventListener('keydown', shortcuts);
    return () => window.removeEventListener('keydown', shortcuts);
  }, [standalone, view, createNewConversation]);

  return (
    <main className="panel">
      {view === 'settings' && <SettingsPanel onClose={standalone ? undefined : close} />}
      {view === 'history' && <ConversationList onClose={close} />}
      {view === 'chat' && <>
        <header className="topbar">
          <img width="29" height="29" src="/icons/icon.svg" alt="" />
          <h1 className={title === 'AI Sidebar' ? 'brand' : undefined} title={title}>{title}</h1>
          <button className="icon-button" title="新建对话 (⌘/Ctrl + Shift + O)" aria-label="新建对话" onClick={createNewConversation}><SquarePen /></button>
          <button className="icon-button" title="历史记录" onClick={() => setView('history')}><History /></button>
          <button className="icon-button" title="设置" onClick={openOptions}><Settings /></button>
        </header>
        <Thread key={currentConversation.id} openSettings={openSettings} />
        <ChatInput key={'input-' + currentConversation.id} onOpenSettings={openSettings} />
      </>}
      {historyError && <p className="history-error" role="alert">历史记录保存失败，请检查扩展存储空间</p>}
      {state.notice && <div className="notice" role="status">{state.notice}
        <button className="icon-button" aria-label="关闭提示" onClick={() => notify('')}><X size={15} /></button>
      </div>}
    </main>
  );
}

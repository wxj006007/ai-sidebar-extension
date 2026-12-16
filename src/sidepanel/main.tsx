import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { ChatProvider } from './context/ChatContext';
import { extensionPlatform, optionsPage } from './platform';
import './styles/index.css';

const root = createRoot(document.getElementById('root')!);

async function start() {
  const preview = import.meta.env.DEV && !globalThis.chrome?.runtime?.id;
  const platform = preview ? (await import('./preview')).previewPlatform : extensionPlatform;
  if (preview) {
    document.title = 'AI Sidebar · 本地预览';
    document.body.classList.add('preview');
  }
  try {
    const history = optionsPage ? { conversations: [], currentConversationId: null } : await platform.load();
    root.render(
      <StrictMode>
        <ChatProvider platform={platform} history={history}><App standalone={optionsPage} /></ChatProvider>
      </StrictMode>
    );
  } catch {
    root.render(<div className="load-error" role="alert">
      无法读取本地对话记录
      <button className="secondary-button" onClick={start}>重新加载</button>
    </div>);
  }
}

void start();

import { contextLabel } from '../../shared/context-format';
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, ChevronDown, Copy, Pencil, RefreshCw, X } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { ChatMessage } from '../../shared/types';
import { useChat } from '../context/ChatContext';
import { splitPrompt } from '../context/compose';
import '../styles/messages.css';

const Highlight = lazy(() => import('./Highlight'));

function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  const { notify } = useChat();
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(timer);
  }, [copied]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
    } catch { notify('复制失败，请选择文本后手动复制'); }
  }
  return <button className="icon-button" onClick={copy} title={copied ? '已复制' : label}>
    {copied ? <Check size={15} color="var(--success)" /> : <Copy size={15} />}
  </button>;
}

function CodeBlock({ className, children }: { className?: string; children?: ReactNode }) {
  const language = className?.match(/language-([\w+#.-]+)/)?.[1];
  const raw = String(children);
  if (!language && !raw.endsWith('\n')) return <code>{children}</code>;
  const code = raw.replace(/\n$/, '');
  const plain = <pre>{code}</pre>;
  return <div className="code-block">
    <div>{language ?? '代码'}<CopyButton value={code} label="复制代码" /></div>
    {language ? <Suspense fallback={plain}><Highlight language={language} code={code} /></Suspense> : plain}
  </div>;
}

const markdown = {
  pre: ({ children }: { children?: ReactNode }) => <>{children}</>,
  code: CodeBlock,
  a: ({ href, children }: { href?: string; children?: ReactNode }) => <a href={href} target="_blank" rel="noreferrer">{children}</a>,
};

function ImagePreview({ images }: { images: string[] }) {
  const [selected, setSelected] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  return <div className="message-images">
    {images.map((url, index) => <button key={index} onClick={() => {
      setSelected(url);
      dialog.current?.showModal();
    }}><img src={url} alt={'图片 ' + (index + 1)} /></button>)}
    <dialog ref={dialog} className="picture-dialog" onClick={() => dialog.current?.close()}>
      <button aria-label="关闭预览"><X size={20} /></button>
      {selected && <img src={selected} alt="图片预览" />}
    </dialog>
  </div>;
}

function MessageEditor({ message, cancel }: { message: ChatMessage; cancel: () => void }) {
  const [question, setQuestion] = useState(() => splitPrompt(message).question);
  const { resend, state } = useChat();
  return <div className="message-editor">
    <textarea autoFocus aria-label="编辑问题" value={question} onChange={event => setQuestion(event.target.value)} />
    <p>重新发送会替换这条消息及后续对话</p>
    <div>
      <button className="secondary-button" onClick={cancel}>取消</button>
      <button className="primary-button" disabled={!!state.reply || !question.trim()} onClick={() => resend(message.id, question.trim())}>重新发送</button>
    </div>
  </div>;
}

interface Props {
  message: ChatMessage;
  retry?: () => void;
  openSettings: () => void;
}

export default function ChatMessageBubble({ message, retry, openSettings }: Props) {
  const { state, isConfigured } = useChat();
  const [editing, setEditing] = useState(false);
  const { content, reasoning, isStreaming, error, source } = message;
  const user = message.role === 'user';
  const display = message.displayContent ?? content;
  const hasImages = !!message.images?.length;
  if (editing) return <MessageEditor message={message} cancel={() => setEditing(false)} />;
  return (
    <article className={user ? 'question' : 'answer'}>
      {user ? (
        <div className="question-bubble">
          {message.sources?.map((page, index) => (
            <small key={index} title={page.url + '\n' + page.selection}>
              {contextLabel(page, index)} · {page.selection || page.title || page.url}
            </small>
          ))}
          {source && <small title={source.url}>{source.title || source.url}</small>}
          {hasImages && <ImagePreview images={message.images!} />}
          {display && <p>{display}</p>}
        </div>
      ) : <>
        <div className="author"><img width="23" height="23" src="/icons/icon.svg" alt="" />{message.modelLabel || 'AI Sidebar'}</div>
        {reasoning && <details open={isStreaming && !content} className="reasoning">
          <summary><ChevronDown size={14} />{isStreaming && !content ? '思考中…' : '思考过程'}</summary>
          <p>{reasoning}</p>
        </details>}
        {content && <div className="markdown"><ReactMarkdown remarkPlugins={[remarkGfm]} components={markdown}>{content}</ReactMarkdown></div>}
        {error && <div className="reply-error" role="alert">{error}<button onClick={openSettings}>检查设置</button></div>}
        {message.stopped && <p className="reply-stopped">已停止生成</p>}
        {isStreaming && <div className="typing" role="status" aria-label="正在生成"><i /><i /><i /></div>}
      </>}
      {!isStreaming && <div className="message-actions">
        {display && <CopyButton value={display} label={user ? '复制问题' : '复制回复'} />}
        {user && display && !state.reply && <button className="icon-button" title="编辑问题" onClick={() => isConfigured ? setEditing(true) : openSettings()}><Pencil size={15} /></button>}
        {retry && <button className="retry" title="重新生成" onClick={retry}><RefreshCw size={14} />{error || user ? '重试' : '重新生成'}</button>}
      </div>}
    </article>
  );
}

import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { ArrowLeft, Ellipsis, FileDown, History, Pencil, Pin, PinOff, Plus, Search, SearchX, Trash2, X } from 'lucide-react';
import type { Conversation } from '../../shared/types';
import { useChat } from '../context/ChatContext';
import { createMarkdownExport, groupConversations } from './conversationHistory';
import '../styles/history.css';

const clock = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit' });
const date = new Intl.DateTimeFormat('zh-CN', { month: 'short', day: 'numeric' });

interface ActionsProps {
  conversation: Conversation;
  anchor: DOMRect;
  onClose: () => void;
}

function ConversationActions({ conversation, anchor, onClose }: ActionsProps) {
  const { state, dispatch } = useChat();
  const [action, setAction] = useState<'menu' | 'rename' | 'delete'>('menu');
  const [title, setTitle] = useState(conversation.title);
  const dialog = useRef<HTMLDialogElement>(null);
  const conversationId = conversation.id;
  const generating = conversationId === state.generatingConversationId;
  const menuPosition = anchor.top < window.innerHeight / 2
    ? { top: anchor.bottom + 4 } : { bottom: window.innerHeight - anchor.top + 4 };

  useLayoutEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);

  function download() {
    const { filename, markdown } = createMarkdownExport(conversation, state.settings);
    const url = URL.createObjectURL(new Blob([markdown], { type: 'text/markdown;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    dialog.current?.close();
  }

  function confirm(event: FormEvent) {
    event.preventDefault();
    if (action === 'rename' && title.trim()) {
      dispatch({ type: 'RENAME_CONVERSATION', conversationId, title: title.trim() });
    } else if (action === 'delete' && !generating) {
      dispatch({ type: 'DELETE_CONVERSATION', conversationId });
    }
    dialog.current?.close();
  }

  const deleting = action === 'delete';
  const label = deleting ? '删除对话' : '重命名对话';
  return (
    <dialog
      ref={dialog}
      className={action === 'menu' ? 'history-menu' : 'history-dialog'}
      style={action === 'menu' ? { ...menuPosition, right: window.innerWidth - anchor.right } : undefined}
      aria-label={action === 'menu' ? '对话操作' : label}
      onClose={onClose}
      onClick={event => {
        if (event.target === event.currentTarget) dialog.current?.close();
      }}
    >
      {action === 'menu' ? (
        <div>
          <button onClick={() => {
            dispatch({ type: 'TOGGLE_PIN', conversationId });
            dialog.current?.close();
          }}>
            {conversation.pinned ? <><PinOff size={16} />取消置顶</> : <><Pin size={16} />置顶</>}
          </button>
          <button onClick={() => setAction('rename')}><Pencil size={16} />重命名</button>
          <button onClick={download}><FileDown size={16} />导出 Markdown</button>
          <button
            className="history-delete"
            disabled={generating}
            title={generating ? '请等回复结束后再删除' : undefined}
            onClick={() => setAction('delete')}
          >
            <Trash2 size={16} />删除对话
          </button>
        </div>
      ) : (
        <form onSubmit={confirm}>
          <h2>{deleting ? '删除这段对话？' : label}</h2>
          {deleting ? (
            <p>「{conversation.title}」及其中的所有消息将永久删除。</p>
          ) : (
            <input
              aria-label="对话标题"
              value={title}
              autoFocus
              onFocus={event => event.currentTarget.select()}
              onChange={event => setTitle(event.target.value)}
            />
          )}
          <div className="history-confirm">
            <button type="button" className="secondary-button" autoFocus={deleting} onClick={() => dialog.current?.close()}>
              取消
            </button>
            <button
              type="submit"
              className={deleting ? 'primary-button history-delete' : 'primary-button'}
              disabled={deleting ? generating : !title.trim()}
            >
              {deleting ? '确认删除' : '保存'}
            </button>
          </div>
        </form>
      )}
    </dialog>
  );
}

export default function ConversationList({ onClose }: { onClose: () => void }) {
  const { state, dispatch, createNewConversation } = useChat();
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<{ id: string; anchor: DOMRect } | null>(null);
  const search = useRef<HTMLInputElement>(null);
  const groups = useMemo(() => groupConversations(state.conversations, query), [state.conversations, query]);
  const active = selected && state.conversations.find(conversation => conversation.id === selected.id);
  const hasQuery = !!query.trim();

  return (
    <div className="history-panel">
      <header className="history-wrap">
        <div className="history-heading">
          <button className="icon-button" aria-label="返回对话" title="返回对话" onClick={onClose}>
            <ArrowLeft size={19} />
          </button>
          <h1>历史记录</h1>
          <button className="primary-button" onClick={() => {
            createNewConversation();
            onClose();
          }}>
            <Plus size={16} />新对话
          </button>
        </div>
        <div className="history-search">
          <Search size={16} />
          <input
            ref={search}
            type="search"
            aria-label="搜索标题或消息"
            placeholder="搜索标题或消息"
            value={query}
            onChange={event => setQuery(event.target.value)}
            onKeyDown={event => {
              if (event.key !== 'Escape') return;
              if (event.nativeEvent.isComposing || query) event.stopPropagation();
              if (!event.nativeEvent.isComposing) setQuery('');
            }}
          />
          {query && (
            <button className="icon-button" aria-label="清空搜索" title="清空搜索" onClick={() => {
              setQuery('');
              search.current?.focus();
            }}>
              <X size={15} />
            </button>
          )}
        </div>
      </header>

      <div className="history-results" key={query.trim()}>
        {groups.size === 0 && (
          <div className="history-empty" role="status">
            {hasQuery ? <SearchX size={30} /> : <History size={30} />}
            {hasQuery ? '没有找到匹配的对话' : '暂无历史记录'}
          </div>
        )}
        <div className="history-wrap">
          {Array.from(groups, ([label, entries]) => (
            <section key={label}>
              <h2>{label === '已置顶' && <Pin size={13} />}{label}</h2>
              {entries.map(({ conversation, snippet }) => {
                const { id, title, messages, updatedAt } = conversation;
                const generating = id === state.generatingConversationId;
                const failed = messages[messages.length - 1].error;
                const current = id === state.currentConversationId;
                const formatter = label === '今天' || label === '昨天' ? clock : date;
                return (
                  <div className="history-row" key={id}>
                    <button
                      className="history-open"
                      aria-current={current || undefined}
                      title={title}
                      onClick={() => {
                        dispatch({ type: 'SWITCH_CONVERSATION', conversationId: id });
                        onClose();
                      }}
                    >
                      <span className="history-title">{title}</span>
                      <span className="history-details">
                        {generating && <span>{state.stopping ? '正在停止' : '正在回复'} · </span>}
                        {!generating && failed && !snippet && <span className="history-failed">回复失败 · </span>}
                        {snippet || `${messages.length} 条消息 · ${formatter.format(updatedAt)}`}
                      </span>
                    </button>
                    <button
                      className="icon-button"
                      aria-label={`更多操作，${title}`}
                      aria-haspopup="dialog"
                      title="更多操作"
                      onClick={event => setSelected({ id, anchor: event.currentTarget.getBoundingClientRect() })}
                    >
                      <Ellipsis size={18} />
                    </button>
                  </div>
                );
              })}
            </section>
          ))}
        </div>
      </div>
      {selected && active && (
        <ConversationActions conversation={active} anchor={selected.anchor} onClose={() => setSelected(null)} />
      )}
    </div>
  );
}

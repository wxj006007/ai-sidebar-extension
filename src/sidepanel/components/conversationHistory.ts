import type { ChatMessage, Conversation, Settings } from '../../shared/types';
import { splitPrompt } from '../context/compose.ts';

const monthFormat = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long' });

type HistoryEntry = { conversation: Conversation; snippet?: string };

function messageText(message: ChatMessage): string {
  let text = message.displayContent ?? message.content;
  if (message.role === 'user' && message.displayContent == null && text.startsWith('【网页上下文】')) {
    // 兼容缺少 displayContent 的旧记录，只保留问题。
    const { prefix, question } = splitPrompt(message);
    text = prefix ? question : '';
  }
  if (message.error) return [text, message.error].filter(Boolean).join('\n\n');
  return text;
}

function searchSnippet(messages: readonly ChatMessage[], term: string): string | undefined {
  for (const message of messages) {
    if (message.role === 'system') continue;
    const content = messageText(message).replace(/\s+/g, ' ').trim();
    const matchStart = content.toLocaleLowerCase().indexOf(term);
    if (matchStart < 0) continue;
    const start = Math.max(0, matchStart - 12);
    const end = matchStart + Math.max(term.length, 36);
    return (start > 0 ? '…' : '') + content.slice(start, end) + (end < content.length ? '…' : '');
  }
}

export function groupConversations(conversations: readonly Conversation[], query: string, now = new Date()) {
  const term = query.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
  const dayStart = (daysAgo: number) =>
    new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo).getTime();
  const today = dayStart(0);
  const yesterday = dayStart(1);
  const sevenDays = dayStart(6);
  const sorted = conversations
    .filter(conversation => conversation.messages.length > 0)
    .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.updatedAt - a.updatedAt);
  const groups = new Map<string, HistoryEntry[]>();

  for (const conversation of sorted) {
    let snippet: string | undefined;
    if (term && !conversation.title.replace(/\s+/g, ' ').toLocaleLowerCase().includes(term)) {
      snippet = searchSnippet(conversation.messages, term);
      if (snippet === undefined) continue;
    }

    const { pinned, updatedAt } = conversation;
    let label = '已置顶';
    if (!pinned) {
      if (updatedAt >= today) label = '今天';
      else if (updatedAt >= yesterday) label = '昨天';
      else if (updatedAt >= sevenDays) label = '过去 7 天';
      else label = monthFormat.format(updatedAt);
    }
    const entry = { conversation, snippet };
    const group = groups.get(label);
    if (group) group.push(entry);
    else groups.set(label, [entry]);
  }

  return groups;
}

export function createMarkdownExport(conversation: Conversation, settings: Pick<Settings, 'apiKey' | 'savedModels'>) {
  const keys = [settings.apiKey, ...settings.savedModels.map(model => model.apiKey ?? '')]
    .map(key => key.trim())
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);

  function exportText(text: string) {
    const withoutImages = text.replace(/data:image\/[^\s<>"'`()\[\]]+/gi, '（图片）');
    return keys.reduce((value, key) => value.split(key).join('（密钥已隐藏）'), withoutImages);
  }

  const title = exportText(conversation.title).trim().replace(/\s+/g, ' ') || '对话';
  const heading = title.replace(/[\\`*_{}\[\]<>#!~|]/g, '\\$&');
  const fileTitle = Array.from(title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-')).slice(0, 60).join('');
  const sections = [`# ${heading}`];

  for (const message of conversation.messages) {
    if (message.role === 'system') continue;
    const text = exportText(messageText(message));
    const images = message.images?.length ?? 0;
    const attachment = images > 0 ? `（${images} 张图片）` : '';
    const body = [text, attachment].filter(Boolean).join('\n\n').trimEnd();
    if (!body) continue;
    const role = message.role === 'user' ? '用户' : 'AI';
    sections.push(`## ${role}\n\n${body}`);
  }

  return { filename: `对话 - ${fileTitle}.md`, markdown: sections.join('\n\n') + '\n' };
}

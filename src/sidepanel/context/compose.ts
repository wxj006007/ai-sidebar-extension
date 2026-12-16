import type { ChatMessage, HistoryEntry, PageContext, PageContextMode } from '../../shared/types.ts';
import { HISTORY_RECENT_MESSAGES, SUMMARIZE_PAGE_PROMPT, TRANSLATE_SELECTION_PROMPT } from '../../shared/constants.ts';
import { buildUserContent } from '../../shared/context-format.ts';

export const tools = {
  summary: { name: '总结网页', placeholder: '补充你关注的重点（可选）', options: [] },
  translate: { name: '翻译文本', placeholder: '输入或粘贴要翻译的文字…', options: ['中英互译', '中文', '英语', '日语', '韩语', '德语', '法语', '西班牙语'] },
  polish: { name: '润色写作', placeholder: '输入想润色的内容…', options: ['自然流畅', '简洁明了', '正式专业', '轻松友好'] },
  ideas: { name: '头脑风暴', placeholder: '你想围绕什么主题找灵感？', options: ['创意发散', '方案对比', '行动清单'] },
};

export type Tool = keyof typeof tools;
export interface Draft {
  text: string;
  images: string[];
  contexts: PageContext[];
  tool?: Tool;
  option?: string;
}
export const emptyDraft: Draft = { text: '', images: [], contexts: [] };

export function pageImages(draft: Draft) {
  return draft.contexts.flatMap(page => page.images ?? []);
}

export function canSend(draft: Draft): boolean {
  if (draft.tool === 'summary') return draft.contexts.some(page => !!page.text);
  if (draft.tool) return !!(draft.text.trim() || draft.contexts.some(page => page.selection || page.text));
  return !!(draft.text.trim() || draft.images.length || pageImages(draft).length);
}

function instruction({ tool, option, contexts }: Draft): string {
  switch (tool) {
    case 'summary': return SUMMARIZE_PAGE_PROMPT;
    case 'translate':
      if (option && option !== '中英互译') return '请将下列内容翻译成' + option + '，忠实传达原意，保留原文格式。';
      if (contexts.some(page => page.selection)) return TRANSLATE_SELECTION_PROMPT;
      return '请将下列内容翻译成中文，若原文为中文则翻译成英文。保留原文格式，只输出译文。';
    case 'polish': return '请用' + (option || '自然流畅') + '的表达润色下列文字，保留原意和原文语言，直接给出润色结果。';
    case 'ideas': return '围绕下列主题进行头脑风暴，按「' + (option || '创意发散') + '」的方式给出具体、有区别且可操作的建议。';
    default: return '';
  }
}

export function compose(draft: Draft, mode: PageContextMode): ChatMessage {
  const { contexts, tool } = draft;
  const [context] = contexts;
  const input = draft.text.trim();
  const prompt = [instruction(draft), input].filter(Boolean).join('\n\n');
  const content = buildUserContent(prompt, contexts, mode);
  const subject = input || context?.selection || context?.title || '当前页';
  const display = tool ? tools[tool].name + ' · ' + subject : input;
  const images = [...pageImages(draft), ...draft.images];
  return {
    id: crypto.randomUUID(), role: 'user', content, timestamp: Date.now(),
    displayContent: content === display ? undefined : display,
    images: images.length ? images : undefined,
    sources: contexts.length ? contexts.map(({ title, url, selection, attachFullPage }) => ({
      title, url, selection, attachFullPage,
    })) : undefined,
  };
}

// 只修改问题部分，保留发送时已经固化的网页快照（含旧版消息）。
export function splitPrompt(message: ChatMessage) {
  const marker = '\n\n【问题】\n';
  const displayOffset = message.displayContent !== undefined && message.content.endsWith(marker + message.displayContent)
    ? message.content.length - (marker + message.displayContent).length : -1;
  const index = !message.content.startsWith('【网页上下文】') ? -1
    : displayOffset >= 0 ? displayOffset : message.content.lastIndexOf(marker);
  const offset = index < 0 ? 0 : index + marker.length;
  return { prefix: message.content.slice(0, offset), question: message.content.slice(offset) };
}

export function historyFor(messages: ChatMessage[]): HistoryEntry[] {
  const entries: HistoryEntry[] = [];
  for (const { role, content, images, error, isStreaming } of messages) {
    if (role === 'system' || error || isStreaming || (!content && !images?.length)) continue;
    if (role === 'assistant' && content.startsWith('⚠️')) continue;
    entries.push({ role, content, images });
  }
  return entries.length > HISTORY_RECENT_MESSAGES + 2
    ? [...entries.slice(0, 2), ...entries.slice(-HISTORY_RECENT_MESSAGES)] : entries;
}

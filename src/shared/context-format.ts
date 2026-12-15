import type { PageContext, PageContextMode } from './types';

/** 选中片段前后文窗口半径（字符，单侧） */
export const CONTEXT_WINDOW_RADIUS = 2000;

/**
 * 归一化空白，与 content script 正文提取的规则保持一致：
 * 连续空格/制表/不换行空格 → 单空格；多个空行 → 两个换行。
 * 保证 selection 与正文可以互相定位。
 */
export function normalizeWhitespace(s: string): string {
  return s
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n\n')
    .trim();
}

/**
 * 在正文中定位选中片段，切出「片段 ± radius」的上下文窗口。
 * 定位失败（跨节点复杂选择等）返回空串，调用方应退化为仅发片段。
 */
export function extractContextWindow(
  pageText: string,
  selection: string,
  radius: number = CONTEXT_WINDOW_RADIUS
): string {
  if (!pageText || !selection) return '';
  const idx = pageText.indexOf(selection);
  if (idx === -1) return '';
  const start = Math.max(0, idx - radius);
  const end = Math.min(pageText.length, idx + selection.length + radius);
  const prefix = start > 0 ? '…' : '';
  const suffix = end < pageText.length ? '…' : '';
  return prefix + pageText.slice(start, end) + suffix;
}

/**
 * 拼装发给模型的用户消息（含网页上下文）。
 * 纯函数：sidepanel 发送前调用，结果同时用于 API 与对话历史（上下文固化）。
 *
 * 结构约定（与 SYSTEM_PROMPT 对应）：
 * - 有选中片段：片段单独标注；attachFullPage 或 mode=full 时追加完整正文，
 *   否则按 mode 追加窗口上下文（window）或不追加（selection）
 * - 无选中但 attachFullPage（附加当前页/总结技能）：追加完整正文
 * - 无选中且无 attachFullPage（空白处右键）：仅标题 + URL
 */
export function buildUserContent(
  text: string,
  context: PageContext | null | undefined,
  mode: PageContextMode
): string {
  if (!context || (!context.selection && !context.title && !context.url)) {
    return text;
  }

  const parts: string[] = ['【网页上下文】'];
  if (context.title) parts.push(`标题: ${context.title}`);
  if (context.url) parts.push(`URL: ${context.url}`);

  if (context.selection) {
    parts.push(`用户在页面中选中的片段:\n${context.selection}`);
    if (context.text) {
      if (context.attachFullPage || mode === 'full') {
        parts.push(`页面正文（仅供理解背景，选中片段出自其中）:\n${context.text}`);
      } else if (mode === 'window') {
        const win = extractContextWindow(context.text, context.selection);
        if (win) {
          parts.push(`选中片段的上下文（仅供理解背景）:\n${win}`);
        }
      }
    }
  } else if (context.attachFullPage && context.text) {
    parts.push(`页面正文:\n${context.text}`);
  }

  parts.push('', `【问题】\n${text}`);
  return parts.join('\n');
}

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

export function contextLabel(context: Pick<PageContext, 'attachFullPage'>, index: number) {
  return context.attachFullPage ? '网页正文' : '注释 ' + (index + 1);
}

// 多个片段共用一份问题。相同页面快照的全文或相同窗口只附一次。
export function buildUserContent(
  text: string,
  context: PageContext | PageContext[] | null | undefined,
  mode: PageContextMode
): string {
  const pages = Array.isArray(context) ? context : context ? [context] : [];
  const contexts = pages.filter(page => page.selection || page.title || page.url);
  if (!contexts.length) return text;

  const parts = ['【网页上下文】'];
  const backgrounds = new Set<string>();
  contexts.forEach((page, index) => {
    parts.push('【' + contextLabel(page, index) + '】');
    if (page.title) parts.push('标题: ' + page.title);
    if (page.url) parts.push('URL: ' + page.url);
    if (page.selection) parts.push('用户在页面中选中的片段:\n' + page.selection);
    if (!page.text) return;

    const full = page.attachFullPage || (page.selection && mode === 'full');
    let background = '';
    if (full) background = page.text;
    else if (page.selection && mode === 'window') background = extractContextWindow(page.text, page.selection);
    if (!background) return;
    const key = page.url + '\n' + background;
    if (backgrounds.has(key)) return;
    backgrounds.add(key);
    const label = page.selection ? '页面正文（仅供理解背景，选中片段出自其中）' : '页面正文';
    parts.push((full ? label : '选中片段的上下文（仅供理解背景）') + ':\n' + background);
  });
  parts.push('', '【问题】\n' + text);
  return parts.join('\n');
}

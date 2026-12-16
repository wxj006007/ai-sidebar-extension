import type { SavedModel } from './types.ts';

const labels = new Map([
  ['none', '关闭'], ['minimal', '极低'], ['low', '低'], ['medium', '中'],
  ['high', '高'], ['xhigh', '极高'], ['max', '最高'], ['ultra', 'Ultra'],
]);

export function effortLabel(level: string) {
  return labels.get(level) ?? level;
}

// Magpie 同时提供字符串数组和 Codex 风格的 { effort } 数组。
export function readLevels(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const levels = new Set<string>();
  for (const item of raw) {
    const value = typeof item === 'string' ? item : item?.effort;
    if (typeof value !== 'string') continue;
    const level = value.trim();
    if (/^[a-zA-Z0-9_-]{1,48}$/.test(level)) levels.add(level);
  }
  return [...levels];
}

export function effortChoices(model: Pick<SavedModel, 'reasoningLevels'>) {
  return model.reasoningLevels ?? ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
}

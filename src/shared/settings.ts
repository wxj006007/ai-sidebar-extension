import { v5 as uuidv5 } from 'uuid';
import { DEFAULT_SETTINGS } from './constants.ts';
import type { SavedModel, Settings } from './types.ts';

const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? value as Record<string, unknown> : {};
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

// 旧列表允许重名。首次保存前，面板和 worker 分别读取也必须得到相同的 uid。
function legacyUid(id: string, index: number): string {
  return uuidv5(`ai-sidebar/model/${index}/${id}`, uuidv5.URL);
}

function findModel(models: SavedModel[], value: string) {
  return models.find((m) => m.uid === value) ?? models.find((m) => m.id === value);
}

function normalizeModels(raw: unknown, selected: string) {
  const models: SavedModel[] = [];
  const uids = new Set<string>();
  for (const [index, item] of (Array.isArray(raw) ? raw : []).entries()) {
    const source = record(item);
    const id = text(typeof item === 'string' ? item : source.id);
    if (!id) continue;

    let uid = text(source.uid);
    if (!uid || uids.has(uid)) uid = legacyUid(id, index);
    uids.add(uid);
    const model: SavedModel = { uid, id };
    for (const key of ['alias', 'baseUrl', 'apiKey'] as const) {
      const value = text(source[key]);
      if (value) model[key] = value;
    }
    models.push(model);
  }

  // 旧版本曾把当前模型的 uid 当成 API 模型名重复追加到列表里。
  const savedModels = models.filter((m) => !(UUID.test(m.id) && (uids.has(m.id) || m.id === selected)));
  let active = findModel(savedModels, selected);
  if (!active && selected && !UUID.test(selected)) {
    // 更早的版本只保存 model 字符串，允许当前模型不在收藏夹里。
    active = { uid: legacyUid(selected, savedModels.length), id: selected };
    savedModels.push(active);
  }
  return { savedModels, model: active?.uid ?? '' };
}

export function siteHostname(value: string): string {
  const input = value.trim();
  if (!input || /[\\*\s]/.test(input) || input.startsWith('/')) return '';
  try {
    const url = new URL(input.includes('://') ? input : 'https://' + input);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return '';
    return url.hostname;
  } catch {
    return '';
  }
}

export function normalizeSettings(raw: unknown): Settings {
  const source = record(raw);
  const { pageContextMode, theme, hiddenFabSites, showFab, showSelectionToolbar } = source;
  let mode = pageContextMode ?? (source.includePageText ? 'full' : DEFAULT_SETTINGS.pageContextMode);
  if (mode === 'page') mode = 'full';
  return {
    ...DEFAULT_SETTINGS,
    ...normalizeModels(source.savedModels, text(source.model)),
    baseUrl: text(source.baseUrl),
    apiKey: text(source.apiKey),
    pageContextMode: mode === 'full' || mode === 'selection' ? mode : 'window',
    hiddenFabSites: Array.isArray(hiddenFabSites) ? [...new Set(hiddenFabSites.map(text).map(siteHostname).filter(Boolean))] : [],
    theme: theme === 'light' || theme === 'dark' ? theme : DEFAULT_SETTINGS.theme,
    showFab: typeof showFab === 'boolean' ? showFab : DEFAULT_SETTINGS.showFab,
    showSelectionToolbar: typeof showSelectionToolbar === 'boolean'
      ? showSelectionToolbar : DEFAULT_SETTINGS.showSelectionToolbar,
  };
}

export function resolveModelConfig(settings: Settings) {
  const active = findModel(settings.savedModels, settings.model);
  return {
    baseUrl: text(active?.baseUrl) || text(settings.baseUrl),
    apiKey: text(active?.apiKey) || text(settings.apiKey),
    modelId: text(active?.id),
  };
}

export function isValidBaseUrl(value: string): boolean {
  try {
    const { protocol } = new URL(value);
    return protocol === 'https:' || protocol === 'http:';
  } catch {
    return false;
  }
}

export function isReady(settings: Settings): boolean {
  const { baseUrl, apiKey, modelId } = resolveModelConfig(settings);
  return !!(modelId && apiKey && isValidBaseUrl(baseUrl));
}

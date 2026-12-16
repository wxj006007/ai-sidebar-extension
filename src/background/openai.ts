import { SYSTEM_PROMPT } from '../shared/constants.ts';
import { isValidBaseUrl } from '../shared/settings.ts';
import { readLevels } from '../shared/reasoning.ts';
import type { HistoryEntry, ModelCatalog } from '../shared/types.ts';

interface Endpoint {
  baseUrl: string;
  apiKey: string;
}

interface Prompt {
  text: string;
  images?: string[];
  history?: HistoryEntry[];
}

export interface Reply {
  content: string;
  reasoning: string;
}

function apiError(data: { error?: string | { message?: string }; message?: string }) {
  const error = data?.error;
  return typeof error === 'string' ? error : error?.message || data?.message;
}

async function request(endpoint: Endpoint, path: string, options: RequestInit) {
  const baseUrl = endpoint.baseUrl?.trim();
  if (!isValidBaseUrl(baseUrl)) throw new Error('请填写有效的 API 地址（http 或 https）');
  const headers: Record<string, string> = {};
  if (options.body) headers['Content-Type'] = 'application/json';
  if (endpoint.apiKey?.trim()) headers.Authorization = `Bearer ${endpoint.apiKey.trim()}`;
  const response = await fetch(`${baseUrl.replace(/\/+$/, '')}/${path}`, { ...options, headers });
  if (!response.ok) {
    const body = await response.text();
    let detail = body;
    try {
      detail = apiError(JSON.parse(body)) || body;
    } catch {
      // 部分网关返回纯文本错误。
    }
    throw new Error(`HTTP ${response.status} ${detail.slice(0, 300)}`.trim());
  }
  return response;
}

export async function listModels(endpoint: Endpoint): Promise<ModelCatalog> {
  const response = await request(endpoint, 'models', { signal: AbortSignal.timeout(15000) });
  const body = await response.json().catch(() => null);
  if (!Array.isArray(body?.data)) {
    throw new Error(apiError(body) || '服务未返回有效的模型列表，请检查 API 地址');
  }
  const models = new Set<string>();
  const levels = new Map<string, string[]>();
  for (const row of body.data) {
    const id = typeof row?.id === 'string' ? row.id.trim() : '';
    if (!id) continue;
    models.add(id);
    const offered = readLevels(row.reasoning_levels) ?? readLevels(row.supported_reasoning_levels);
    if (offered) levels.set(id, offered);
    else if (row.reasoning === false) levels.set(id, []);
  }
  const catalog: ModelCatalog = { models: [...models] };
  if (levels.size) catalog.reasoningLevels = Object.fromEntries(levels);
  return catalog;
}

function toApiContent(text: string, images?: string[]) {
  if (!images?.length) return text;
  return [
    { type: 'text', text },
    ...images.map((url) => ({ type: 'image_url', image_url: { url } })),
  ];
}

// OpenAI 兼容网关有时在最后一条 data 后直接关闭连接。结束时也要解码剩余字节和行。
async function* readPackets(response: Response) {
  if (response.headers.get('content-type')?.includes('application/json')) {
    yield await response.json();
    return;
  }
  if (!response.body) return;
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      const lines = buffer.split(/\r\n|\r|\n/);
      buffer = done ? '' : lines.pop()!;
      for (const raw of lines) {
        const line = raw.trim();
        if (!line.startsWith('data:') && !line.startsWith('{')) continue;
        const data = line.startsWith('data:') ? line.slice(5).trim() : line;
        if (data === '[DONE]') return;
        if (!data || data === 'ping') continue;
        try {
          yield JSON.parse(data);
        } catch {
          throw new Error('无法解析服务返回的消息');
        }
      }
      if (done) return;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

function parseThinking(raw: string, reasoning: string): Reply {
  const start = raw.indexOf('<think>');
  if (start < 0) return { content: raw, reasoning };
  const end = raw.indexOf('</think>', start + 7);
  return {
    content: raw.slice(0, start) + (end < 0 ? '' : raw.slice(end + 8)),
    reasoning: reasoning || raw.slice(start + 7, end < 0 ? undefined : end),
  };
}

export async function* streamReply(
  config: Endpoint & { modelId: string; reasoningEffort?: string },
  { text, images, history = [] }: Prompt,
  signal: AbortSignal
): AsyncGenerator<Reply> {
  const messages = [
    { role: 'system', content: SYSTEM_PROMPT },
    ...history.map((m) => ({ role: m.role, content: toApiContent(m.content, m.images) })),
    { role: 'user', content: toApiContent(text, images) },
  ];
  const response = await request(config, 'chat/completions', {
    method: 'POST',
    body: JSON.stringify({ model: config.modelId, messages, stream: true, reasoning_effort: config.reasoningEffort }),
    signal,
  });

  let content = '';
  let reasoning = '';
  for await (const packet of readPackets(response)) {
    if (packet?.error || (!packet?.choices && packet?.message)) {
      throw new Error(apiError(packet) || '服务返回错误，请稍后重试');
    }
    const choice = packet?.choices?.[0];
    const delta = choice?.delta ?? choice?.message;
    const thought = delta?.reasoning_content || delta?.reasoning;
    if (!delta?.content && !thought) continue;
    content += delta.content || '';
    reasoning += thought || '';
    yield parseThinking(content, reasoning);
  }
  if (!content.trim() && !reasoning.trim()) {
    throw new Error('模型没有返回内容，请检查 API 地址和模型配置');
  }
}

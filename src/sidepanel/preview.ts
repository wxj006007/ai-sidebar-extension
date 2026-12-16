import { DEFAULT_SETTINGS } from '../shared/constants';
import { applySettingsPatch, normalizeSettings } from '../shared/settings';
import { MessageType } from '../shared/types';
import type { PanelPlatform } from './platform';

// 仅由 Vite 开发入口加载。所有请求都留在当前标签页，刷新后可检查设置和历史。
const prefix = 'sidebar-preview:' + (new URLSearchParams(location.search).get('demo') || 'chat');
const settingsKey = prefix + ':settings';
const models = [
  'deepseek-v3', 'claude-sonnet-4-6', 'qwen3.6-plus', 'gpt-5.9', 'gemini-3-flash',
  'sub2api-gpt-5.10', 'gpt-image-2', 'deepseek-v4-flash-anthropic', 'text-embedding-3-small',
  'gemini-3-pro-image-preview', 'qwen3-rerank', 'custom-chat',
];
const savedModels = models.slice(0, 5).map(id => ({ id, uid: id }));
let settings = normalizeSettings(JSON.parse(sessionStorage.getItem(settingsKey) || 'null') ?? (
  prefix.endsWith(':setup') ? DEFAULT_SETTINGS : {
    baseUrl: 'https://preview.invalid/v1', apiKey: 'preview', model: models[0], savedModels,
  }
));

const page = {
  title: '城市中的自然 · 屋顶花园', url: 'https://example.org/gardens', selection: '',
  text: '屋顶花园能吸收雨水，减少建筑的热量积聚。花园的植物为城市里的传粉昆虫提供了栖息地。',
};

export const previewPlatform: PanelPlatform = {
  async load() {
    return JSON.parse(sessionStorage.getItem(prefix) || 'null') ?? { conversations: [], currentConversationId: null };
  },
  async save(_, next) { sessionStorage.setItem(prefix, JSON.stringify(next)); },
  connect(receive) {
    let timer: number | undefined;
    let content = '';
    return {
      close() { window.clearInterval(timer); },
      send({ type, requestId, payload }) {
        const respond = (type: MessageType, payload: unknown) => receive({ type, requestId, payload });
        switch (type) {
          case MessageType.GET_SETTINGS:
            respond(MessageType.SETTINGS_UPDATED, settings);
            if (prefix.endsWith(':selection')) queueMicrotask(() => {
              for (const selection of page.text.split('。').filter(Boolean)) {
                respond(MessageType.ASK_WITH_SELECTION, { ...page, selection });
              }
            });
            break;
          case MessageType.SAVE_SETTINGS:
            settings = applySettingsPatch(settings, payload);
            sessionStorage.setItem(settingsKey, JSON.stringify(settings));
            respond(MessageType.SETTINGS_UPDATED, settings);
            break;
          case MessageType.FETCH_MODELS:
            respond(MessageType.MODELS_RESULT, { models, reasoningLevels: { 'gpt-5.9': ['low', 'medium', 'high'] } });
            break;
          case MessageType.TEST_CONNECTION:
            respond(MessageType.TEST_RESULT, { ok: true, modelCount: models.length });
            break;
          case MessageType.GET_TAB_CONTEXT:
            respond(MessageType.TAB_CONTEXT_RESULT, page);
            break;
          case MessageType.SEND_MESSAGE: {
            const reply = payload.text.includes(page.title)
              ? '文章介绍了**屋顶花园**对城市环境的影响。\n\n- **降温**：减少建筑的热量积聚。\n- **吸收雨水**：减轻排水压力。\n- **生物多样性**：为传粉昆虫提供栖息地。'
              : '这是本地预览回复。你可以继续追问，或尝试**附加当前页**。\n\n' +
                '```js\nconst message = "Hello!";\n```';
            content = '';
            timer = window.setInterval(() => {
              content = reply.slice(0, content.length + 2);
              const done = content === reply;
              if (done) window.clearInterval(timer);
              respond(done ? MessageType.RECEIVE_REPLY_DONE : MessageType.RECEIVE_REPLY_CHUNK, { content });
            }, 45);
            break;
          }
          case MessageType.STOP_GENERATION:
            window.clearInterval(timer);
            respond(MessageType.RECEIVE_REPLY_DONE, { content });
            break;
        }
      },
    };
  },
};

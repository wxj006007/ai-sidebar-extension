import type { SavedModel } from '../shared/types';

// 顺序也是目录的展示顺序。只看模型系列，避免把协议后缀（如 -anthropic）当作厂商。
const makers: [string, RegExp][] = [
  ['Anthropic', /^claude/],
  ['OpenAI', /^(?:gpt|chatgpt|codex|o[1-9](?:$|[-.]))/],
  ['Google', /^(?:gemini|gemma)/],
  ['DeepSeek', /^deepseek/],
  ['Qwen · 通义千问', /^(?:qwen|qwq)/],
  ['智谱 AI', /^(?:glm|chatglm)/],
  ['Moonshot AI', /^(?:kimi|moonshot)/],
  ['MiniMax', /^minimax/],
  ['xAI', /^grok/],
  ['Meta', /^llama/],
  ['Mistral', /^(?:mistral|mixtral|codestral|devstral|magistral)/],
  ['StepFun · 阶跃星辰', /^step(?:fun|[-0-9])/],
  ['豆包', /^doubao/],
  ['小米', /^(?:mimo|xiaomi)/],
];

const image = '图像生成';
const retrieval = '向量与重排';
const other = '其他';
const order = [...makers.map(([name]) => name), image, retrieval, other];
const natural = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

function category(name: string, maker: string) {
  if (/^(?:gpt-image|dall-e|flux|midjourney|seedream|stable-diffusion)|(?:^|-)seedream-|^(?:gemini|wan|qwen).*-image(?:-|$)/.test(name)) {
    return image;
  }
  if (/(?:^|-)(?:embeddings?|rerank(?:er)?)(?:-|$)/.test(name)) return retrieval;
  return maker;
}

function describe(id: string) {
  // 只在展示时剥离中转前缀，添加和请求始终使用原始 ID。
  const name = id.toLowerCase().replace(/^.*\//, '').replace(/^sub2api-/, '').replace(/[_ ]/g, '-');
  const maker = makers.find(([, prefix]) => prefix.test(name))?.[0] ?? other;
  const group = category(name, maker);
  const dateOrRevision = /-(\d{4}-\d{2}-\d{2}|\d{4,8})(?=-|$)/;
  const snapshot = name.match(dateOrRevision)?.[1].replace(/-/g, '') ?? '';
  // 5.10 在 5.9 之前，5-5 与 5.5 等价。日期、35b 等参数量不参与版本比较。
  const version = name.replace(dateOrRevision, '').match(/\d+(?:[.-]\d+)*(?=o?(?:-|$))/)?.[0].replace(/-/g, '.') ?? '';
  const preview = /(?:^|-)(?:preview|exp|experimental|beta|alpha)(?:-|$)/.test(name);
  return { name, maker, group, version, snapshot, preview };
}

type Model = Pick<SavedModel, 'id' | 'alias' | 'baseUrl'>;

export function groupModels<T extends Model>(models: T[], query = '') {
  const terms = query.trim().toLowerCase().split(/\s+/);
  const groups = new Map<string, { model: T; info: ReturnType<typeof describe> }[]>();
  for (const model of models) {
    const info = describe(model.id);
    const text = [model.id, model.alias, model.baseUrl, info.maker, info.group, info.version].join(' ').toLowerCase();
    if (!terms.every(term => text.includes(term))) continue;
    const entries = groups.get(info.group) ?? [];
    entries.push({ model, info });
    groups.set(info.group, entries);
  }

  return order.filter(label => groups.has(label)).map(label => {
    const entries = groups.get(label)!;
    entries.sort(({ info: a, model: left }, { info: b, model: right }) => {
      if (label === image || label === retrieval || label === other) return natural.compare(left.id, right.id);
      return natural.compare(b.version, a.version)
        || Number(a.preview) - Number(b.preview)
        || Number(!!a.snapshot) - Number(!!b.snapshot)
        || natural.compare(b.snapshot, a.snapshot)
        || natural.compare(a.name, b.name)
        || natural.compare(left.id, right.id);
    });
    return { label, models: entries.map(entry => entry.model) };
  });
}

export function groupSavedModels(models: SavedModel[], query = '') {
  // 小列表保持收藏顺序，切换器只在模型较多时显示搜索框与分组。
  if (models.length <= 4 && !query.trim()) return [{ label: '', models }];
  const groups = groupModels(models, query);
  if (groups.length === 1) groups[0].label = '';
  return groups;
}

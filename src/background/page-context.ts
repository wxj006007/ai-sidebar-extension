import { MAX_IMAGES_PER_MESSAGE } from '../shared/constants.ts';
import { blobToCompressedDataUrl } from '../shared/image-utils.ts';
import { MessageType, type PageContext } from '../shared/types.ts';

/** 抓取图片 URL 并压缩为 data URL；失败（防盗链/无法解码/超限）返回 null 由调用方剔除 */
async function fetchImageAsDataUrl(url: string): Promise<string | null> {
  try {
    // fetch 同样支持 data:  scheme（页内内联图），统一走压缩链路
    const resp = await fetch(url, { credentials: 'include' });
    if (!resp.ok) return null;
    const blob = await resp.blob();
    return await blobToCompressedDataUrl(blob);
  } catch {
    return null;
  }
}

/** 采集页面上下文：标题/URL/选中文本 + content script 智能提取的正文与选区图片 */
export async function collectPageContext(
  tab: chrome.tabs.Tab,
  selectionText: string,
  extraImageUrls: string[] = []
): Promise<PageContext> {
  const context: PageContext = {
    selection: selectionText || '',
    title: tab.title || '',
    url: tab.url || '',
  };
  const imageUrls: string[] = [...extraImageUrls];
  if (tab.id != null) {
    try {
      const resp = await chrome.tabs.sendMessage(tab.id, {
        type: MessageType.GET_PAGE_CONTEXT,
      });
      if (resp?.ok && resp?.context) {
        // 以 content script 归一化后的选中文字为准（保证能在正文中定位）
        if (resp.context.selection) context.selection = resp.context.selection;
        if (resp.context.text?.trim()) context.text = resp.context.text;
        if (Array.isArray(resp.context.images)) {
          for (const u of resp.context.images) {
            if (typeof u === 'string' && u && !imageUrls.includes(u)) imageUrls.push(u);
          }
        }
      }
    } catch {
      // content script 未注入（如 chrome:// 页面），忽略
    }
  }
  // 图片统一抓回压缩为 data URL：避免防盗链/登录态导致视觉 API 直接拉取失败
  const limited = imageUrls.slice(0, MAX_IMAGES_PER_MESSAGE);
  const dataUrls = await Promise.all(limited.map(fetchImageAsDataUrl));
  const images = dataUrls.filter((u): u is string => !!u);
  if (images.length) context.images = images;
  return context;
}
